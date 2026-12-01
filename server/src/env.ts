// Worker bindings (see server/wrangler.toml). No secrets.
import type { RoomDO } from './room';

export interface Env {
  ROOM: DurableObjectNamespace<RoomDO>;
  /** Comma-separated list of allowed browser origins (GitHub Pages + local dev). */
  ALLOWED_ORIGINS: string;
}
