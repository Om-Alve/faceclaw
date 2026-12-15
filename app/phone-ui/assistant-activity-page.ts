import { NavigatedData, Page } from "@nativescript/core";
import { AssistantActivityViewModel } from "./assistant-activity-view-model";

export function navigatingTo(args: NavigatedData): void {
  const page = args.object as Page;
  const existing = page.bindingContext as AssistantActivityViewModel | undefined;
  if (existing) {
    existing.attach();
  } else {
    page.bindingContext = new AssistantActivityViewModel();
  }
}

export function unloaded(args: NavigatedData): void {
  const page = args.object as Page;
  (page.bindingContext as AssistantActivityViewModel | undefined)?.dispose();
}
