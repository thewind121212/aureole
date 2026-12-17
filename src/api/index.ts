import type { AureoleApi } from "./contract";
import { httpApi } from "./httpApi";

export type { AureoleApi } from "./contract";
export { ApiError, onAuthInterrupted, onPermissionsSeen } from "./http";
export { ROOM_REACTION_EMOJIS } from "./types";
export type * from "./types";

export const api: AureoleApi = httpApi;
