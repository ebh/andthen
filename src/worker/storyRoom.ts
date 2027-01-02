import { DurableObject } from "cloudflare:workers";

import type { LiveMessage } from "../shared/api";
import { hasRoomFor, socketTags, upgradeResponseHeaders, type RoomTimer } from "./http/live";
import { selectPushSender } from "./push/push";
import { bringsAlarmForward, passTimedOutTurn, storedTimerSchema } from "./stories/turnTimeout";

const TIMER_KEY = "turnTimer";

/**
 * Holds one story's live WebSocket connections, and moves its turn on with an alarm set to when
 * time next changes it. The story stays in D1. The Worker calls `notify` after each write: the room
 * tells every socket to refetch and resets the alarm. When the alarm fires, `passTimedOutTurn`
 * saves and pushes the lapsed turn, and the room tells the sockets.
 */
export class StoryRoom extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    // Answered by the runtime without waking the object, so idle sockets stay hibernated.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
  }

  /** Only the Worker can reach this: browsers get `fetch` (the upgrade) and nothing more. */
  async notify(message: LiveMessage, timer: RoomTimer): Promise<void> {
    this.broadcast(message);

    await this.setTimer(timer);
  }

  // Inside `alarm`, `getAlarm` gives null unless a notification has set one meanwhile.
  private async setTimer({ storyId, origin, deadline }: RoomTimer): Promise<void> {
    await this.ctx.storage.put(TIMER_KEY, { storyId, origin });
    if (bringsAlarmForward(await this.ctx.storage.getAlarm(), deadline)) {
      await this.ctx.storage.setAlarm(deadline);
    }
  }

  /**
   * Tells every socket to refetch after a change that isn't a turn's: the alarm stays as it is.
   * Only the Worker can reach this.
   */
  refresh(message: LiveMessage): void {
    this.broadcast(message);
  }

  // A throw here makes the runtime retry the alarm. passTimedOutTurn is safe to repeat.
  override async alarm(): Promise<void> {
    const { storyId, origin } = storedTimerSchema.parse(await this.ctx.storage.get(TIMER_KEY));

    const { saved, turn } = await passTimedOutTurn(this.env.DB, () => selectPushSender(this.env), {
      storyId,
      origin,
      now: Date.now(),
    });

    if (turn === null) {
      return;
    }
    if (saved) {
      this.broadcast({ version: turn.version });
    }
    await this.setTimer({ storyId, origin, deadline: turn.deadline });
  }

  override fetch(request: Request): Response {
    const tags = socketTags(request);
    if (!hasRoomFor(tags, (tag) => this.ctx.getWebSockets(tag))) {
      return new Response("Too many live connections", { status: 429 });
    }
    const pair = new WebSocketPair();
    this.ctx.acceptWebSocket(pair[1], tags);

    return new Response(null, {
      status: 101,
      webSocket: pair[0],
      headers: upgradeResponseHeaders(request),
    });
  }

  // Clients only listen. Without a handler, a message would be logged as an error.
  override webSocketMessage(): void {}

  private broadcast(message: LiveMessage): void {
    const text = JSON.stringify(message);

    for (const socket of this.ctx.getWebSockets()) {
      try {
        socket.send(text);
      } catch {
        // A socket that is already closing must not stop the others hearing the message.
      }
    }
  }
}
