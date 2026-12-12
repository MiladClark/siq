import { LocalVideoTrack, Track } from "livekit-client";

// MediaProjection owns capture. Use a writable track where available so frame
// delivery doesn't depend on animation callbacks from a visible WebView.
type Generator = MediaStreamTrack & { writable: WritableStream<VideoFrame> };
type GeneratorConstructor = new (options: { kind: "video" }) => Generator;

let nextRequest = 0;

export function captureAndroidScreen(): Promise<LocalVideoTrack> {
  const android = window.SiqAndroid!;
  const id = ++nextRequest;
  return new Promise((resolve, reject) => {
    let closed = false;
    let busy = false;
    let track: LocalVideoTrack | undefined;
    let writer: WritableStreamDefaultWriter<VideoFrame> | undefined;
    let canvas: HTMLCanvasElement | undefined;

    function finish() {
      if (closed) return;
      closed = true;
      clearTimeout(timeout);
      window.removeEventListener("siq:screen-frame", draw);
      window.removeEventListener("siq:screen-ended", ended);
      android.stopScreen(id);
      void writer?.close().catch(() => {});
      if (!track) reject(new DOMException("Capture cancelled", "NotAllowedError"));
    }
    function ended(event: Event) {
      if ((event as CustomEvent).detail !== id) return;
      finish();
      // The OS can stop the share independently of the LiveKit participant.
      track?.mediaStreamTrack.dispatchEvent(new Event("ended"));
      track?.stop();
    }
    async function draw(event: Event) {
      if (busy || closed || (event as CustomEvent).detail !== id) return;
      busy = true;
      let bitmap: ImageBitmap | undefined;
      try {
        const response = await fetch("/screen.jpg?id=" + id, { cache: "no-store" });
        if (!response.ok) throw new Error("Capture stopped");
        bitmap = await createImageBitmap(await response.blob());
        if (closed) return;
        if (!track) {
          const Generator = (window as Window & { MediaStreamTrackGenerator?: GeneratorConstructor }).MediaStreamTrackGenerator;
          let media: MediaStreamTrack;
          if (Generator && typeof VideoFrame !== "undefined") {
            const output = new Generator({ kind: "video" });
            writer = output.writable.getWriter();
            media = output;
          } else {
            canvas = document.createElement("canvas");
            canvas.width = bitmap.width;
            canvas.height = bitmap.height;
            media = canvas.captureStream(15).getVideoTracks()[0];
          }
          track = new class extends LocalVideoTrack {
            override stop() { finish(); super.stop(); }
          }(media);
          track.source = Track.Source.ScreenShare;
        }
        if (writer) {
          const frame = new VideoFrame(bitmap, { timestamp: Math.round(performance.now() * 1000) });
          try { await writer.write(frame); } finally { frame.close(); }
        } else {
          canvas!.getContext("2d")!.drawImage(bitmap, 0, 0);
        }
        clearTimeout(timeout);
        resolve(track);
      } catch {
        if (!closed) {
          reject(new Error("Screen capture failed"));
          ended(event);
        }
      } finally {
        bitmap?.close();
        busy = false;
      }
    }
    const timeout = window.setTimeout(finish, 90000);
    window.addEventListener("siq:screen-frame", draw);
    window.addEventListener("siq:screen-ended", ended);
    android.startScreen(id);
  });
}
