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

export function answerShownMs(text: string): number {
  const words = text.split(/\s+/).filter(Boolean).length;
  return Math.min(MAX_SHOWN_MS, Math.max(MIN_SHOWN_MS, LOOK_MS + words * READ_MS_PER_WORD));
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
