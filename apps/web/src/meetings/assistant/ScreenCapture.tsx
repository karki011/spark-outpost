import { useEffect, useRef, useState } from 'react';
import { canCaptureScreen, captureScreenshot } from '../../chat/attachments/capture-screenshot.ts';
import { useAttachFiles } from '../use-meetings.ts';

export function Camera() {
  return (
    <svg
      width="15"
      height="15"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      aria-hidden="true"
    >
      <path d="M2 7h5l2-3h6l2 3h5v13H2zM16 13a4 4 0 1 1-8 0 4 4 0 0 1 8 0" />
    </svg>
  );
}

export function ScreenCapture({ id, finish }: { id: string; finish: (added: boolean) => void }) {
  const attach = useAttachFiles(id);
  const [file, setFile] = useState<File | null>(null);
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  const image = useRef<HTMLImageElement>(null);
  useEffect(() => {
    if (!file || !image.current) return;
    const preview = URL.createObjectURL(file);
    image.current.src = preview;
    return () => URL.revokeObjectURL(preview);
  }, [file]);
  async function capture() {
    setPending(true);
    try {
      setFile(await captureScreenshot());
      setFailed(false);
    } catch {
      setFailed(true);
    } finally {
      setPending(false);
    }
  }
  return (
    <>
      <div className="mt-assist-scroll" data-capturing={pending || undefined}>
        <strong>Review screenshot</strong>
        {file && <img className="mt-assist-preview" ref={image} alt="Screenshot preview" />}
        <p>
          {file
            ? 'Adding this image saves it to this meeting and shares it with the meeting assistant.'
            : 'Choose a window or screen. You’ll review the image before sharing it with the meeting assistant.'}
        </p>
        {!canCaptureScreen() && (
          <div role="alert">
            Screen capture is unavailable here. Add a screenshot from the meeting’s Context pane.
          </div>
        )}
        {failed && (
          <div role="alert">
            No screenshot captured. Check screen recording permissions or choose another window.
          </div>
        )}
        {attach.isError && <div role="alert">{attach.error.message}</div>}
      </div>
      <div className="mt-assist-row">
        <button className="btn sm ghost" disabled={attach.isPending} onClick={() => finish(false)}>
          Discard
        </button>
        {file ? (
          <button
            className="btn sm primary"
            disabled={attach.isPending}
            onClick={() => attach.mutate(file, { onSuccess: () => finish(true) })}
          >
            {attach.isPending ? 'Adding…' : 'Add to context'}
          </button>
        ) : (
          <button
            className="btn sm primary"
            disabled={!canCaptureScreen() || pending}
            onClick={() => void capture()}
          >
            <Camera />
            Choose screen
          </button>
        )}
      </div>
    </>
  );
}
