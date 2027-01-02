import type { PreviewHandoverResponse } from "../../shared/api";
import type { ApiFailure } from "../api/api";
import type { ArrivedPass } from "../services/handover";
import { describeFailure, isSuspensionRefusal } from "./messages";
import { isolated } from "./turnSummary";

const ONLY_IF_YOU_DID =
  "Go on only if you just tapped “Open And then” in your browser. If someone sent you a link, don’t.";

/** What the page asks before the app becomes the person in the browser. */
export interface HandoverQuestion {
  title: string;
  /** Says which story follows, or null when none does. */
  storyLead: string | null;
  notes: readonly string[];
  agree: string;
  agreeing: string;
}

export function handoverQuestion(
  type: ArrivedPass["type"],
  { displayName, storyId, storyCount, needsMerge }: PreviewHandoverResponse,
): HandoverQuestion {
  const name = displayName === null ? null : isolated(displayName);
  const storyLead = storyId === null ? null : "Your browser has this story open:";
  const warnings = type === "app_started" ? [] : [ONLY_IF_YOU_DID];
  if (!needsMerge) {
    return {
      title: name === null ? "Open as the person in your browser?" : `Open as ${name}?`,
      storyLead,
      notes: [
        ...warnings,
        `This app then reads and writes as ${name ?? "the person in your browser"}.`,
      ],
      agree: name === null ? "Open And then" : `Open as ${name}`,
      agreeing: "Opening…",
    };
  }

  const asName = name === null ? "" : ` as ${name}`;
  const leaves = type === "app_started" ? "" : " Your browser then stops showing what it had.";

  return {
    title: "Put your stories together?",
    storyLead,
    notes: [...warnings, `${whatComes(storyCount, asName)}${leaves}`, "You can’t undo this."],
    agree: "Put them together",
    agreeing: "Putting them together…",
  };
}

function whatComes(count: number, asName: string): string {
  if (count === 0) {
    return `What you wrote${asName} in your browser joins the stories in this app.`;
  }

  return count === 1
    ? `You’re in 1 story${asName} in your browser. It joins the stories in this app.`
    : `You’re in ${count.toString()} stories${asName} in your browser. They join the stories in this app.`;
}

export interface HandoverProblem {
  title: string;
  help: string;
  canTryAgain: boolean;
}

export function handoverProblem(type: ArrivedPass["type"], failure: ApiFailure): HandoverProblem {
  if (failure.type === "rejected" && failure.code === "handover_invalid") {
    return {
      title: "This link has stopped working",
      help: `It works once, for five minutes. Go back to your browser and ${type === "app_started" ? "try again" : "tap “Open And then” again"}.`,
      canTryAgain: false,
    };
  }

  return {
    title: "Couldn’t open your stories",
    help: describeHandoverFailure(failure),
    canTryAgain: !isSuspensionRefusal(failure),
  };
}

/** Why a yes did not work, where asking again can. */
export function describeHandoverFailure(failure: ApiFailure): string {
  return describeFailure(failure, {}, "Couldn’t open your stories. Try again.");
}
