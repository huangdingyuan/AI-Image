"use client";

import {
  AlertCircle,
  Download,
  ExternalLink,
  Image as ImageIcon,
  LoaderCircle,
  RotateCcw,
  Sparkles,
  X,
} from "lucide-react";
import { FormEvent, useEffect, useRef, useState } from "react";
import { ASPECT_RATIOS, MAX_PROMPT_LENGTH, MAX_PROVIDER_MINUTES, type AspectRatio } from "@/lib/options";

type JobState = "idle" | "submitting" | "queued" | "processing" | "succeeded" | "failed";

const PROMPT_EXAMPLES = [
  "雨后的上海街头，电影感构图，霓虹倒影，35mm 胶片质感",
  "一只在窗边晒太阳的橘猫，清晨柔光，生活摄影，浅景深",
  "极简主义产品海报，磨砂玻璃与银色金属，柔和棚拍光",
];

const ERROR_COPY: Record<string, string> = {
  invalid_input: "请检查提示词和画面比例。",
  rate_limited: "请求太快，请稍后再试。",
  missing_provider_config: "服务端尚未配置 Qwen API。",
  provider_rejected: "画面请求未通过，请调整提示词后重试。",
  provider_timeout: "生成超时，请重新尝试。",
  provider_unavailable: "图像服务暂时不可用，请稍后再试。",
  internal_error: "生成失败，请稍后重试。",
};

function ratioValue(ratio: AspectRatio) {
  return ratio.replace(":", " / ");
}

export function Generator() {
  const [prompt, setPrompt] = useState("");
  const [aspectRatio, setAspectRatio] = useState<AspectRatio>("1:1");
  const [jobState, setJobState] = useState<JobState>("idle");
  const [taskId, setTaskId] = useState<string | null>(null);
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const startedAt = useRef(0);

  const active = jobState === "submitting" || jobState === "queued" || jobState === "processing";
  const canSubmit = prompt.trim().length > 0 && !active;

  useEffect(() => {
    if (!taskId || !active) return;

    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const controller = new AbortController();

    async function poll() {
      if (cancelled) return;
      if (Date.now() - startedAt.current > MAX_PROVIDER_MINUTES * 60_000) {
        setJobState("failed");
        setErrorCode("provider_timeout");
        setTaskId(null);
        return;
      }

      try {
        const response = await fetch(`/api/task/${encodeURIComponent(taskId!)}`, {
          signal: controller.signal,
          cache: "no-store",
        });
        const payload = (await response.json()) as
          | { status: "queued" | "processing" }
          | { status: "succeeded"; imageUrl: string }
          | { status: "failed"; error: string }
          | { error: string };

        if (cancelled) return;

        if (response.ok && "status" in payload) {
          switch (payload.status) {
            case "queued":
            case "processing":
              setJobState(payload.status);
              break;
            case "succeeded":
              setImageUrl(payload.imageUrl);
              setJobState("succeeded");
              setTaskId(null);
              return;
            case "failed":
              setErrorCode(payload.error);
              setJobState("failed");
              setTaskId(null);
              return;
          }
        } else if (response.status >= 500 || response.status === 429) {
          // Keep polling through transient service failures.
        } else {
          setErrorCode("error" in payload ? payload.error : "internal_error");
          setJobState("failed");
          setTaskId(null);
          return;
        }
      } catch {
        if (controller.signal.aborted || cancelled) return;
      }

      timer = setTimeout(poll, 3_000);
    }

    timer = setTimeout(poll, 1_500);
    return () => {
      cancelled = true;
      controller.abort();
      if (timer) clearTimeout(timer);
    };
  }, [active, taskId]);

  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => {
      setElapsed(Math.floor((Date.now() - startedAt.current) / 1000));
    }, 1_000);
    return () => clearInterval(timer);
  }, [active]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const cleanPrompt = prompt.trim();
    if (!cleanPrompt || active) return;

    startedAt.current = Date.now();
    setElapsed(0);
    setImageUrl(null);
    setErrorCode(null);
    setJobState("submitting");

    try {
      const response = await fetch("/api/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt: cleanPrompt, aspectRatio }),
      });
      const payload = (await response.json()) as { taskId?: string; error?: string };

      if (!response.ok || !payload.taskId) {
        setErrorCode(payload.error || "internal_error");
        setJobState("failed");
        return;
      }

      setTaskId(payload.taskId);
      setJobState("queued");
    } catch {
      setErrorCode("internal_error");
      setJobState("failed");
    }
  }

  function stopWaiting() {
    setTaskId(null);
    setJobState("idle");
    setElapsed(0);
  }

  const statusText =
    jobState === "submitting"
      ? "正在提交任务"
      : jobState === "queued"
        ? "已进入队列"
        : jobState === "processing"
          ? "正在生成画面"
          : "";

  return (
    <div className="shell">
      <header className="topbar">
        <a className="brand" href="/" aria-label="Qwen Image Demo 首页">
          <span className="brand-mark">
            <Sparkles size={17} aria-hidden="true" />
          </span>
          <span>QWEN / IMAGE</span>
        </a>
        <span className="demo-pill">API DEMO</span>
      </header>

      <main className="workspace">
        <section className="control-panel" aria-labelledby="prompt-heading">
          <div>
            <p className="eyebrow">TEXT TO IMAGE</p>
            <h1 id="prompt-heading">描述你想看到的画面</h1>
            <p className="supporting-copy">输入一段完整描述，选择画面比例，然后开始生成。</p>
          </div>

          <form onSubmit={handleSubmit} className="prompt-form">
            <label htmlFor="prompt">画面提示词</label>
            <textarea
              id="prompt"
              value={prompt}
              maxLength={MAX_PROMPT_LENGTH}
              onChange={(event) => setPrompt(event.target.value)}
              placeholder="例如：雨后的上海街头，电影感构图，霓虹倒影..."
              rows={7}
              disabled={active}
            />
            <div className="field-meta">
              <span>中文或英文均可</span>
              <span>
                {prompt.length} / {MAX_PROMPT_LENGTH}
              </span>
            </div>

            <fieldset className="ratio-group" disabled={active}>
              <legend>画面比例</legend>
              <div className="ratio-grid">
                {ASPECT_RATIOS.map((ratio) => (
                  <button
                    key={ratio.value}
                    type="button"
                    className={aspectRatio === ratio.value ? "ratio-button active" : "ratio-button"}
                    aria-pressed={aspectRatio === ratio.value}
                    onClick={() => setAspectRatio(ratio.value)}
                  >
                    {ratio.label}
                  </button>
                ))}
              </div>
            </fieldset>

            <div className="example-list" aria-label="示例提示词">
              {PROMPT_EXAMPLES.map((example) => (
                <button
                  key={example}
                  type="button"
                  onClick={() => setPrompt(example)}
                  disabled={active}
                  className="example-button"
                >
                  {example}
                </button>
              ))}
            </div>

            {active ? (
              <button type="button" className="secondary-button" onClick={stopWaiting}>
                <X size={17} aria-hidden="true" />
                停止等待
              </button>
            ) : (
              <button type="submit" className="primary-button" disabled={!canSubmit}>
                <Sparkles size={18} aria-hidden="true" />
                生成图片
              </button>
            )}
          </form>

          <p className="privacy-note">密钥仅在服务端使用，页面不会接触 API Key。</p>
        </section>

        <section className="stage" aria-live="polite" aria-busy={active}>
          <div className="stage-header">
            <div>
              <p className="eyebrow">RESULT</p>
              <h2>生成结果</h2>
            </div>
            {active ? (
              <span className="status-badge">
                <LoaderCircle size={15} className="spin" aria-hidden="true" />
                {elapsed}s
              </span>
            ) : null}
          </div>

          <div className="stage-body">
            {jobState === "succeeded" && imageUrl ? (
              <div className="result-wrap">
                {/* The image comes from a temporary signed URL proxied by our API. */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={imageUrl}
                  alt="Qwen 生成的图片"
                  className="result-image"
                  style={{ aspectRatio: ratioValue(aspectRatio) }}
                />
                <div className="result-actions">
                  <a
                    className="secondary-button"
                    href={imageUrl}
                    target="_blank"
                    rel="noreferrer"
                  >
                    <ExternalLink size={17} aria-hidden="true" />
                    打开原图
                  </a>
                  <a className="primary-button" href={`${imageUrl}&download=1`}>
                    <Download size={17} aria-hidden="true" />
                    下载图片
                  </a>
                  <button
                    type="button"
                    className="icon-button"
                    onClick={() => {
                      setImageUrl(null);
                      setJobState("idle");
                      setErrorCode(null);
                    }}
                    aria-label="重新生成"
                    title="重新生成"
                  >
                    <RotateCcw size={17} aria-hidden="true" />
                  </button>
                </div>
              </div>
            ) : active ? (
              <div className="pending-wrap">
                <div
                  className="pending-frame"
                  style={{ aspectRatio: ratioValue(aspectRatio) }}
                >
                  <LoaderCircle size={32} className="spin" aria-hidden="true" />
                  <strong>{statusText}</strong>
                  <span>通常需要 15–40 秒</span>
                </div>
              </div>
            ) : jobState === "failed" ? (
              <div className="message-panel error-panel">
                <AlertCircle size={26} aria-hidden="true" />
                <h2>没有生成成功</h2>
                <p>{ERROR_COPY[errorCode || "internal_error"] || ERROR_COPY.internal_error}</p>
              </div>
            ) : (
              <div className="message-panel empty-panel">
                <div
                  className="empty-frame"
                  style={{ aspectRatio: ratioValue(aspectRatio) }}
                >
                  <ImageIcon size={34} strokeWidth={1.4} aria-hidden="true" />
                  <span>YOUR IMAGE</span>
                </div>
                <h2>画面会出现在这里</h2>
                <p>在左侧写下描述，生成的图片仅用于当前会话。</p>
              </div>
            )}
          </div>

          <footer className="stage-footer">
            临时图片地址由模型服务提供，可能会在 24 小时后失效。
          </footer>
        </section>
      </main>
    </div>
  );
}
