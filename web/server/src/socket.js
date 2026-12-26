import { findOrQueue, disconnectUser } from "./matchmaking.js";
import { getStore } from "./store.js";
import { Filter } from "bad-words";
import { generateIcebreaker, summarizeConversation } from "./ai.js";
import {
  REPORT_BAN_THRESHOLD,
  MAX_IMAGE_BASE64,
  MESSAGE_RATE_LIMIT,
  MESSAGE_RATE_WINDOW
} from "./config.js";
import {
  validateFindPayload,
  validateMessagePayload,
  validateImagePayload,
  validateTypingPayload,
  validateWebRTCPayload,
  validateUserIdPayload,
  validateVideoChatMessagePayload
} from "./validation.js";
import { createLogger } from "./logger.js";

const logger = createLogger("socket");
const filter = new Filter();

const socketToUser = new Map(); // socketId → userId
const userToSocket = new Map(); // userId → socketId
const userPrefs    = new Map(); // userId → { gender, pref, interests, languages, vibes }

function makeRateLimiter() {
  let count = 0;
  let windowStart = Date.now();
  return function check() {
    const now = Date.now();
    if (now - windowStart > MESSAGE_RATE_WINDOW) { count = 0; windowStart = now; }
    count++;
    return count <= MESSAGE_RATE_LIMIT;
  };
}

let _io = null;
let _cleanupInterval = null;

export function getOnlineCount() {
  return _io ? _io.sockets.sockets.size : 0;
}

export function getSocketStats() {
  return {
    totalSockets: _io ? _io.sockets.sockets.size : 0,
    mappedUsers: userToSocket.size,
    socketToUserMappings: socketToUser.size
  };
}

function broadcastOnlineCount() {
  if (_io) _io.emit("online_count", { count: getOnlineCount() });
}

async function isBanned(userId) {
  try {
    const count = await getStore().getReportCount(userId);
    return count >= REPORT_BAN_THRESHOLD;
  } catch {
    return false;
  }
}

function getBoundUser(socket) {
  return socketToUser.get(socket.id) || null;
}

// ─────────────────────────────────────────────────────────────────────────────
// doMatch: emit matched IMMEDIATELY (never block on Groq AI), then stream
// an optional icebreaker asynchronously if configured.
// ─────────────────────────────────────────────────────────────────────────────
async function doMatch(io, socketA, socketB, shared, partnerVibesForA, partnerVibesForB) {
  io.to(socketA).emit("matched", { shared, partnerVibes: partnerVibesForA });
  io.to(socketB).emit("matched", { shared, partnerVibes: partnerVibesForB });

  await getStore().incrementStat("active_chats");

  // Non-blocking AI icebreaker
  const combinedVibes = [...new Set([...(partnerVibesForA || []), ...(partnerVibesForB || [])])];
  generateIcebreaker(shared, combinedVibes)
    .then((icebreaker) => {
      if (!icebreaker) return;
      io.to(socketA).emit("icebreaker", { text: icebreaker });
      io.to(socketB).emit("icebreaker", { text: icebreaker });
    })
    .catch(() => {});
}

// ─────────────────────────────────────────────────────────────────────────────
// autoRequeue: after a pair breaks, immediately try to match the freed user.
// ─────────────────────────────────────────────────────────────────────────────
async function autoRequeue(io, userId) {
  const ps = userToSocket.get(userId);
  if (!ps) return;

  if (await isBanned(userId)) {
    io.to(ps).emit("banned");
    return;
  }

  const prefs = userPrefs.get(userId);
  if (!prefs) {
    io.to(ps).emit("queued");
    return;
  }

  try {
    const match = await findOrQueue(
      userId, prefs.gender, prefs.pref,
      prefs.interests, prefs.languages, prefs.vibes
    );
    if (match) {
      const rps = userToSocket.get(match.partnerId);
      if (rps) {
        const partnerVibesForB = prefs.vibes || [];
        await doMatch(io, ps, rps, match.shared, match.partnerVibes, partnerVibesForB);
        logger.info(`Auto-rematch: ${userId} <-> ${match.partnerId}`);
      } else {
        await getStore().removePair(userId);
        await getStore().enqueue(userId, prefs.gender, prefs.pref, prefs.interests, prefs.languages, prefs.vibes);
        io.to(ps).emit("queued");
      }
    } else {
      io.to(ps).emit("queued");
    }
  } catch (err) {
    logger.error(`autoRequeue error for ${userId}: ${err.message}`);
    io.to(ps).emit("queued");
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// breakPair: disconnect a user, notify their partner, auto-requeue partner.
// ─────────────────────────────────────────────────────────────────────────────
async function breakPair(io, userId, { requeueSelf = false } = {}) {
  const partnerId = await disconnectUser(userId);
  if (partnerId) {
    const ps = userToSocket.get(partnerId);
    if (ps) io.to(ps).emit("stranger_left");
    await getStore().decrementStat("active_chats").catch(() => {});
    await autoRequeue(io, partnerId);
    logger.info(`breakPair: ${userId} freed ${partnerId}`);
  }
  if (requeueSelf) {
    await autoRequeue(io, userId);
  }
  return partnerId;
}

// ─────────────────────────────────────────────────────────────────────────────
export function initSocket(io) {
  _io = io;

  io.on("connection", (socket) => {
    logger.info(`Connected: ${socket.id}`);
    const msgRateOk = makeRateLimiter();
    broadcastOnlineCount();

    // ── find ────────────────────────────────────────────────────────────────
    socket.on("find", async (payload) => {
      const v = validateFindPayload(payload);
      if (v.error) { socket.emit("error_msg", { msg: v.error, details: v.details }); return; }

      const { userId, gender, pref, interests, languages, vibes } = v.data;

      if (await isBanned(userId)) {
        socket.emit("banned");
        socket.disconnect(true);
        return;
      }

      const prevSocket = userToSocket.get(userId);
      if (prevSocket && prevSocket !== socket.id) {
        socketToUser.delete(prevSocket);
      }

      socketToUser.set(socket.id, userId);
      userToSocket.set(userId, socket.id);
      userPrefs.set(userId, { gender, pref, interests, languages, vibes });
      logger.info(`Find: ${userId} (${gender}, pref=${pref})`);

      try {
        const stale = await getStore().getPartner(userId);
        if (stale) {
          await disconnectUser(userId);
          logger.info(`Cleared stale session for ${userId}`);
        }

        const match = await findOrQueue(userId, gender, pref, interests, languages, vibes);
        if (match) {
          const ps = userToSocket.get(match.partnerId);
          if (ps) {
            await doMatch(io, socket.id, ps, match.shared, match.partnerVibes, vibes);
            logger.info(`Matched: ${userId} <-> ${match.partnerId}`);
          } else {
            await getStore().removePair(userId);
            await getStore().removeFromQueue(userId);
            const rematch = await findOrQueue(userId, gender, pref, interests, languages, vibes);
            if (rematch) {
              const rps = userToSocket.get(rematch.partnerId);
              if (rps) {
                await doMatch(io, socket.id, rps, rematch.shared, rematch.partnerVibes, vibes);
                logger.info(`Rematch: ${userId} <-> ${rematch.partnerId}`);
              } else {
                await getStore().removePair(userId);
                await getStore().enqueue(userId, gender, pref, interests, languages, vibes);
                socket.emit("queued");
              }
            } else {
              socket.emit("queued");
            }
          }
        } else {
          socket.emit("queued");
        }
      } catch (err) {
        logger.error(`find error: ${err.message}`);
        socket.emit("error_msg", { msg: "Failed to find match" });
      }
    });

    // ── message ─────────────────────────────────────────────────────────────
    socket.on("message", async (payload) => {
      if (!msgRateOk()) { socket.emit("rate_limited", { msg: "Slow down!" }); return; }
      const v = validateMessagePayload(payload);
      if (v.error) return;
      const boundId = getBoundUser(socket);
      if (!boundId) return;
      const { text, clientMsgId } = v.data;

      if (await isBanned(boundId)) {
        socket.emit("banned");
        socket.disconnect(true);
        return;
      }

      let cleanText = text;
      let wasProfane = false;
      try {
        if (filter.isProfane(text)) { wasProfane = true; cleanText = filter.clean(text); }
      } catch {}
      if (wasProfane) socket.emit("moderation_warning", { msg: "Message filtered for safety." });

      try {
        const partnerId = await getStore().getPartner(boundId);
        if (!partnerId) return;
        const ps = userToSocket.get(partnerId);
        if (ps) {
          io.to(ps).emit("message", { text: cleanText, from: "stranger" });
          socket.emit("message_delivered", { text, clientMsgId });
        }
      } catch (err) { logger.error(`message error: ${err.message}`); }
    });

    // ── image ────────────────────────────────────────────────────────────────
    socket.on("image", async (payload) => {
      if (!msgRateOk()) { socket.emit("rate_limited", { msg: "Slow down!" }); return; }
      const v = validateImagePayload(payload);
      if (v.error) { socket.emit("error_msg", { msg: v.error }); return; }
      const boundId = getBoundUser(socket);
      if (!boundId) return;
      const { dataUrl, caption } = v.data;
      if (dataUrl.length > MAX_IMAGE_BASE64) { socket.emit("error_msg", { msg: "Image too large (max 5MB)." }); return; }
      if (await isBanned(boundId)) {
        socket.emit("banned");
        socket.disconnect(true);
        return;
      }
      try {
        const partnerId = await getStore().getPartner(boundId);
        if (!partnerId) return;
        const ps = userToSocket.get(partnerId);
        if (ps) io.to(ps).emit("image", { dataUrl, caption, from: "stranger" });
      } catch (err) { logger.error(`image error: ${err.message}`); }
    });

    // ── typing ───────────────────────────────────────────────────────────────
    socket.on("typing", async (payload) => {
      const v = validateTypingPayload(payload);
      if (v.error) return;
      const boundId = getBoundUser(socket);
      if (!boundId) return;
      try {
        const partnerId = await getStore().getPartner(boundId);
        if (!partnerId) return;
        const ps = userToSocket.get(partnerId);
        if (ps) io.to(ps).emit("typing", { isTyping: v.data.isTyping });
      } catch (err) { logger.error(`typing error: ${err.message}`); }
    });

    // ── videochat:message ────────────────────────────────────────────────────
    socket.on("videochat:message", async (payload) => {
      if (!msgRateOk()) { socket.emit("rate_limited", { msg: "Slow down!" }); return; }
      const v = validateVideoChatMessagePayload(payload);
      if (v.error) return;
      const boundId = getBoundUser(socket);
      if (!boundId) return;
      let cleanText = v.data.text;
      try {
        if (filter.isProfane(cleanText)) cleanText = filter.clean(cleanText);
      } catch {}
      try {
        const partnerId = await getStore().getPartner(boundId);
        if (!partnerId) return;
        const ps = userToSocket.get(partnerId);
        if (ps) io.to(ps).emit("videochat:message", { text: cleanText });
      } catch (err) { logger.error(`videochat:message error: ${err.message}`); }
    });

    // ── videochat:typing ─────────────────────────────────────────────────────
    socket.on("videochat:typing", async (payload) => {
      const v = validateTypingPayload(payload);
      if (v.error) return;
      const boundId = getBoundUser(socket);
      if (!boundId) return;
      try {
        const partnerId = await getStore().getPartner(boundId);
        if (!partnerId) return;
        const ps = userToSocket.get(partnerId);
        if (ps) io.to(ps).emit("videochat:typing", { isTyping: v.data.isTyping });
      } catch {}
    });

    // ── webrtc:offer ─────────────────────────────────────────────────────────
    socket.on("webrtc:offer", async (payload) => {
      const v = validateWebRTCPayload(payload);
      if (v.error) return;
      const boundId = getBoundUser(socket);
      if (!boundId) return;
      try {
        const partnerId = await getStore().getPartner(boundId);
        if (!partnerId) return;
        const ps = userToSocket.get(partnerId);
        if (ps) io.to(ps).emit("webrtc:offer", { offer: v.data.offer });
      } catch (err) { logger.error(`webrtc:offer error: ${err.message}`); }
    });

    // ── webrtc:answer ────────────────────────────────────────────────────────
    socket.on("webrtc:answer", async (payload) => {
      const v = validateWebRTCPayload(payload);
      if (v.error) return;
      const boundId = getBoundUser(socket);
      if (!boundId) return;
      try {
        const partnerId = await getStore().getPartner(boundId);
        if (!partnerId) return;
        const ps = userToSocket.get(partnerId);
        if (ps) io.to(ps).emit("webrtc:answer", { answer: v.data.answer });
      } catch (err) { logger.error(`webrtc:answer error: ${err.message}`); }
    });

    // ── webrtc:ice ───────────────────────────────────────────────────────────
    socket.on("webrtc:ice", async (payload) => {
      const v = validateWebRTCPayload(payload);
      if (v.error) return;
      const boundId = getBoundUser(socket);
      if (!boundId) return;
      try {
        const partnerId = await getStore().getPartner(boundId);
        if (!partnerId) return;
        const ps = userToSocket.get(partnerId);
        if (ps) io.to(ps).emit("webrtc:ice", { candidate: v.data.candidate });
      } catch (err) { logger.error(`webrtc:ice error: ${err.message}`); }
    });

    // ── webrtc:end / webrtc:decline ──────────────────────────────────────────
    socket.on("webrtc:end", async (payload) => {
      const v = validateUserIdPayload(payload);
      if (v.error) return;
      const boundId = getBoundUser(socket);
      if (!boundId) return;
      try {
        const partnerId = await getStore().getPartner(boundId);
        if (!partnerId) return;
        const ps = userToSocket.get(partnerId);
        if (ps) io.to(ps).emit("webrtc:end");
      } catch (err) { logger.error(`webrtc:end error: ${err.message}`); }
    });

    socket.on("webrtc:decline", async (payload) => {
      const v = validateUserIdPayload(payload);
      if (v.error) return;
      const boundId = getBoundUser(socket);
      if (!boundId) return;
      try {
        const partnerId = await getStore().getPartner(boundId);
        if (!partnerId) return;
        const ps = userToSocket.get(partnerId);
        if (ps) io.to(ps).emit("webrtc:decline");
      } catch (err) { logger.error(`webrtc:decline error: ${err.message}`); }
    });

    // ── next ─────────────────────────────────────────────────────────────────
    socket.on("next", async (payload) => {
      const v = validateFindPayload(payload);
      if (v.error) { socket.emit("error_msg", { msg: v.error }); return; }
      const { userId, gender, pref, interests, languages, vibes } = v.data;

      if (await isBanned(userId)) {
        socket.emit("banned");
        socket.disconnect(true);
        return;
      }

      const boundId = getBoundUser(socket) || userId;
      socketToUser.set(socket.id, boundId);
      userToSocket.set(boundId, socket.id);
      userPrefs.set(boundId, { gender, pref, interests, languages, vibes });

      try {
        await breakPair(io, boundId, { requeueSelf: false });

        const match = await findOrQueue(boundId, gender, pref, interests, languages, vibes);
        if (match) {
          const ps = userToSocket.get(match.partnerId);
          if (ps) {
            await doMatch(io, socket.id, ps, match.shared, match.partnerVibes, vibes);
            logger.info(`Next match: ${boundId} <-> ${match.partnerId}`);
          } else {
            await getStore().removePair(boundId);
            await getStore().enqueue(boundId, gender, pref, interests, languages, vibes);
            socket.emit("queued");
          }
        } else {
          socket.emit("queued");
        }
      } catch (err) {
        logger.error(`next error: ${err.message}`);
        socket.emit("error_msg", { msg: "Failed to find new match" });
      }
    });

    // ── stop ─────────────────────────────────────────────────────────────────
    socket.on("stop", async (payload) => {
      const v = validateUserIdPayload(payload);
      if (v.error) return;
      const boundId = getBoundUser(socket);
      if (!boundId) return;
      try {
        await breakPair(io, boundId, { requeueSelf: false });
        socket.emit("stopped");
      } catch (err) { logger.error(`stop error: ${err.message}`); }
    });

    // ── report ───────────────────────────────────────────────────────────────
    socket.on("report", async (payload) => {
      const v = validateUserIdPayload(payload);
      if (v.error) return;
      const boundId = getBoundUser(socket);
      if (!boundId) return;
      try {
        const s = getStore();
        const partnerId = await s.getPartner(boundId);
        if (!partnerId) { socket.emit("error_msg", { msg: "No active chat to report" }); return; }

        await disconnectUser(boundId);
        const count = await s.addReport(partnerId);
        await s.decrementStat("active_chats").catch(() => {});
        socket.emit("reported_ok");

        const ps = userToSocket.get(partnerId);
        if (ps) {
          if (count >= REPORT_BAN_THRESHOLD) {
            io.to(ps).emit("banned");
            const partnerSocket = io.sockets.sockets.get(ps);
            partnerSocket?.disconnect(true);
            logger.warn(`${partnerId} banned & disconnected after ${count} reports`);
          } else {
            io.to(ps).emit("stranger_left");
            await autoRequeue(io, partnerId);
          }
        }
        logger.info(`${boundId} reported ${partnerId} (count: ${count})`);
      } catch (err) { logger.error(`report error: ${err.message}`); }
    });

    // ── submit_for_summary ───────────────────────────────────────────────────
    socket.on("submit_for_summary", async (payload) => {
      const boundId = getBoundUser(socket);
      if (!boundId || !Array.isArray(payload?.messages)) return;
      try {
        const summary = await summarizeConversation(payload.messages);
        if (summary) socket.emit("chat_summary", { summary });
      } catch {}
    });

    // ── rate_stranger ────────────────────────────────────────────────────────
    socket.on("rate_stranger", async (payload) => {
      const boundId = getBoundUser(socket);
      if (!boundId || !payload || typeof payload !== "object") return;
      const { stars } = payload;
      if (typeof stars !== "number" || stars < 1 || stars > 5) return;
      try {
        const recentPartner = await getStore().getRecentPartner(boundId).catch(() => null);
        if (recentPartner) {
          await getStore().addRating(boundId, recentPartner, Math.round(stars));
          socket.emit("rating_saved");
        }
      } catch (err) { logger.error(`rate_stranger error: ${err.message}`); }
    });

    // ── disconnect ───────────────────────────────────────────────────────────
    socket.on("disconnect", async (reason) => {
      const userId = socketToUser.get(socket.id);
      if (userId) {
        if (userToSocket.get(userId) === socket.id) {
          userToSocket.delete(userId);
          try {
            await breakPair(io, userId, { requeueSelf: false });
          } catch (err) {
            logger.error(`disconnect cleanup error: ${err.message}`);
          }
        }
        socketToUser.delete(socket.id);
        userPrefs.delete(userId);
      }
      logger.info(`Disconnected: ${socket.id} (${reason})`);
      broadcastOnlineCount();
    });

    socket.on("error", (err) => {
      logger.error(`Socket error ${socket.id}: ${err.message}`);
    });
  });

  if (_cleanupInterval) clearInterval(_cleanupInterval);
  _cleanupInterval = setInterval(async () => {
    try {
      const s = getStore();
      for (const [userId, socketId] of userToSocket.entries()) {
        if (!io.sockets.sockets.has(socketId)) {
          logger.info(`Cleanup: ghost mapping for ${userId}`);
          userToSocket.delete(userId);
          socketToUser.delete(socketId);
          userPrefs.delete(userId);
          await s.removeFromQueue(userId).catch(() => {});
        }
      }
    } catch (err) {
      logger.error(`Cleanup error: ${err.message}`);
    }
  }, 120_000);
  _cleanupInterval.unref();
}
