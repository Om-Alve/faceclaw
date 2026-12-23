import type { TaskLineState } from "../../assistant/task-line";
import { stripHudMarkdown } from "../../assistant/hud-text";
import type { GrayImage } from "../../graphics/image";
import type { Plane } from "../../graphics/plane";
import type { InputEvent } from "../gestures";
import type { Layer, LayerContext, PaintBelow } from "../layers";
import { inputDialogParts, paintInputDialog, type InputDialogContent } from "./input-dialog";

// How long an answer stays up by itself: a moment to look, then time to read it.
const LOOK_MS = 3000;
const READ_MS_PER_WORD = 300;
const MIN_SHOWN_MS = 5000;
const MAX_SHOWN_MS = 12_000;

/** A card says more than its words, and may be asked about. */
const MIN_CARD_SHOWN_MS = 12_000;
const MAX_CARD_SHOWN_MS = 30_000;

function shownMs(text: string, least: number, most: number): number {
  const words = text.split(/\s+/).filter(Boolean).length;
  return Math.min(most, Math.max(least, LOOK_MS + words * READ_MS_PER_WORD));
}

export function answerShownMs(text: string): number {
  return shownMs(text, MIN_SHOWN_MS, MAX_SHOWN_MS);
}

/** How long a card that came up by itself stays, given it in words. */
export function cardShownMs(summary: string): number {
  return shownMs(summary, MIN_CARD_SHOWN_MS, MAX_CARD_SHOWN_MS);
}

const MORE_LABEL = "Tap for more";

export type TaskResult = { state: Extract<TaskLineState, "answer" | "failed">; text: string };

/**
 * What a Hermes task came to, with the view to itself: how a finished task
 * wakes the glasses. A tap opens the task and a double tap is done with it;
 * left alone it goes by itself, and the home screen keeps its line.
 */
export class TaskResultLayer implements Layer {
  readonly clearsView = true;

  constructor(
    private readonly result: TaskResult,
    private readonly callbacks: { onOpen: () => void; onDone: () => void },
  ) {}

  paint(_ctx: LayerContext, paintBelow: PaintBelow): GrayImage {
    const image = paintBelow();
    paintInputDialog(image, this.content());
    return image;
  }

  paintParts(): Plane[] | null {
    return inputDialogParts(this.content());
  }

  handleInput(event: InputEvent, _ctx: LayerContext): void {
    if (event.type === "click") this.callbacks.onOpen();
    else if (event.type === "double-click") this.callbacks.onDone();
  }

  private content(): InputDialogContent {
    const { state, text } = this.result;
    const content: InputDialogContent = {
      title: "Hermes",
      mark: state,
      status: "",
      text: stripHudMarkdown(text),
      menu: null,
      pageIndex: 0,
      onPageInfo: ({ pages }) => { content.status = pages > 1 ? MORE_LABEL : ""; },
    };
    return content;
  }
}
