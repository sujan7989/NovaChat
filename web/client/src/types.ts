export type Gender = "male" | "female" | "other";
export type Pref = "male" | "female" | "any";
export type AppState = "landing" | "setup" | "searching" | "chatting";

export interface Message {
  id: string;
  clientMsgId?: string;
  from: "me" | "stranger";
  type: "text" | "image";
  text?: string;
  dataUrl?: string;
  caption?: string;
  timestamp: number;
  delivered?: boolean;
  /** System notice rendered as a centered pill (match found, stranger left, …). */
  system?: boolean;
}

export interface UserProfile {
  userId: string;
  gender: Gender;
  pref: Pref;
  interests: string[];
  languages?: string[];  // optional array — empty means "any language"
  vibes?: string[];      // optional array of mood tags
}
