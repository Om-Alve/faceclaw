import { CLOUD_STT_SAMPLE_RATE, type CloudSttClient, type CloudSttOptions, encodeBase64 } from "./cloud-stt";
import { openSocket, type SocketConnection } from "./socket";

/**
 * Gemini live transcription over WebSocket. Works with a free-tier API key.
 * https://ai.google.dev/gemini-api/docs/live-api/live-transcribe
 *
 * Push-to-talk (or the caller's pause detection) defines the utterance, so the
 * server's own voice detection is off and each utterance is one "activity":
 * activityStart, audio, activityEnd. What the docs leave out, seen on the live
 * service:
 *  - Interim text is cumulative within an activity; the final replaces it.
 *  - ACTIVITY_END follows the final, and comes alone if nothing was said.
 *  - An activityStart sent before that ACTIVITY_END is silently lost along with
 *    its audio, so audio waits here in the meantime.
 *  - An activity without any audio ends the whole session.
 *
 * Google ends a session after ten minutes; ReconnectingSttClient opens the next.
 */

const WS_URL =
  "wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent";
const MODEL_ID = "models/gemini-transcribe-live-1";
const AUDIO_MIME_TYPE = `audio/pcm;rate=${CLOUD_STT_SAMPLE_RATE}`;

/** The server refused the setup; this is also how it reports an invalid API key. */
const CLOSE_INVALID_REQUEST = 1007;
/** Shared by refused access (permanent) and session timeouts (worth a reconnect). */
const CLOSE_POLICY = 1008;

/** The regional code Gemini lists for each ISO 639-1 language Translate offers. */
const LANGUAGE_CODES: Record<string, string> = {
  ar: "ar-EG",
  zh: "cmn-Hans-CN",
  nl: "nl-NL",
  en: "en-US",
  fr: "fr-FR",
  de: "de-DE",
  el: "el-GR",
  he: "he-IL",
  hi: "hi-IN",
  id: "id-ID",
  it: "it-IT",
  ja: "ja-JP",
  ko: "ko-KR",
  pl: "pl-PL",
  pt: "pt-BR",
  ru: "ru-RU",
  es: "es-419",
  sv: "sv-SE",
  th: "th-TH",
  tr: "tr-TR",
  uk: "uk-UA",
  vi: "vi-VN",
};

type Boundary = "segment" | "finish";

export class GeminiSttClient implements CloudSttClient {
  private ws: SocketConnection | null = null;
  private ready = false;
  private closed = false;
  /** Audio and boundaries not sent yet, in order. */
  private readonly queue: (Uint8Array | Boundary)[] = [];
  private activityOpen = false;
  /** The boundary that ended the current activity, until the server confirms it. */
  private ending: Boundary | null = null;
  private finalText = "";
  private interimText = "";

  constructor(private readonly options: CloudSttOptions) {}

  start(): void {
    if (this.closed || this.ws) return;
    const listener = {
      onOpen: () => {
        if (!this.closed) this.send(setupMessage(this.options.language ?? ""));
      },
      onTextMessage: (message: string) => {
        if (!this.closed) this.handleMessage(String(message));
      },
      onClosed: (code: number, reason: string) => {
        this.ready = false;
        if (this.closed) return;
        const message = `Gemini: ${reason || "connection closed."}`;
        const refused = code === CLOSE_INVALID_REQUEST || (code === CLOSE_POLICY && /permission|api key/i.test(reason));
        if (refused) this.options.onError(message);
        else this.options.onDisconnected?.(message);
      },
      onFailure: (message: string) => {
        if (!this.closed) this.options.onDisconnected?.(`Gemini connection failed: ${String(message)}`);
      },
    };
    try {
      this.ws = openSocket(WS_URL, listener, { name: "x-goog-api-key", value: this.options.apiKey });
      this.options.onStatus("Connecting to Gemini...");
    } catch (error) {
      this.options.onDisconnected?.(`Gemini connection failed: ${String((error as Error)?.message ?? error)}`);
    }
  }

  /** Feed PCM (16 kHz signed-16-bit LE). */
  acceptPcm(pcm: Uint8Array): void {
    if (pcm.length) this.enqueue(pcm);
  }

  commitSegment(): void {
    this.enqueue("segment");
  }

  finish(): void {
    this.enqueue("finish");
  }

  stop(): void {
    this.closed = true;
    this.ready = false;
    this.queue.length = 0;
    try {
      this.ws?.close(1000, "bye");
    } catch {
      // ignore
    }
    this.ws = null;
  }

  private enqueue(item: Uint8Array | Boundary): void {
    if (this.closed) return;
    this.queue.push(item);
    this.drain();
  }

  /** Send what is queued, up to a boundary the server has yet to confirm. */
  private drain(): void {
    while (this.ready && !this.ending && this.queue.length) {
      const item = this.queue.shift()!;
      if (typeof item !== "string") {
        if (!this.activityOpen) {
          this.activityOpen = true;
          this.send({ realtimeInput: { activityStart: {} } });
        }
        this.send({ realtimeInput: { audio: { data: encodeBase64(item), mimeType: AUDIO_MIME_TYPE } } });
      } else if (this.activityOpen) {
        this.ending = item;
        this.send({ realtimeInput: { activityEnd: {} } });
      } else if (item === "finish") {
        this.complete(item);
      }
    }
  }

  private send(message: object): void {
    if (this.closed) return;
    try {
      if (this.ws?.sendText(JSON.stringify(message)) === false) this.options.onDisconnected?.("Gemini send failed.");
    } catch (error) {
      this.options.onDisconnected?.(`Gemini send failed: ${String(error)}`);
    }
  }

  private handleMessage(text: string): void {
    let message: any;
    try {
      message = JSON.parse(text);
    } catch {
      return;
    }
    if (message?.setupComplete) {
      this.ready = true;
      this.options.onStatus("Listening (Gemini)...");
      this.options.onReady?.();
      this.drain();
      return;
    }
    const final = message?.serverContent?.inputTranscription?.text;
    const interim = message?.serverContent?.interimInputTranscription?.text;
    if (final) {
      this.finalText = joinText(this.finalText, String(final));
      this.interimText = "";
    } else if (interim) {
      this.interimText = String(interim);
    }
    if (final || interim) this.options.onTranscript({ text: this.text(), isFinal: false });
    if (message?.voiceActivity?.type === "ACTIVITY_END" && this.ending) this.complete(this.ending);
  }

  private text(): string {
    return joinText(this.finalText, this.interimText);
  }

  /** The utterance is over: report it, then go on with audio that waited for it. */
  private complete(boundary: Boundary): void {
    const text = this.text();
    const provisional = !!this.interimText;
    this.finalText = "";
    this.interimText = "";
    this.activityOpen = false;
    this.ending = null;
    this.options.onTranscript({ text, isFinal: true, ...(provisional ? { provisional } : {}), paragraphBreakAfter: boundary === "segment" });
    if (boundary === "finish") this.stop();
    else this.drain();
  }
}

function joinText(first: string, second: string): string {
  return [first.trim(), second.trim()].filter(Boolean).join(" ");
}

function setupMessage(language: string): object {
  const code = LANGUAGE_CODES[language.toLowerCase()] ?? language;
  return {
    setup: {
      model: MODEL_ID,
      generationConfig: { responseModalities: ["TEXT"] },
      // No codes: detect the language.
      inputAudioTranscription: { languageCodes: code ? [code] : [] },
      realtimeInputConfig: { automaticActivityDetection: { disabled: true } },
    },
  };
}
