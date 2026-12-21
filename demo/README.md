# Qwen Image Demo

Minimal image generation demo that depends only on a Qwen Image API key.

## Environment

```text
QWEN_API_KEY=
QWEN_API_BASE_URL=https://dashscope-intl.aliyuncs.com
QWEN_MODEL=qwen-image-2.1-turbo
```

## Run

```powershell
pnpm install
pnpm dev
```

## Deploy

Deploy this directory as the Vercel project root. The app has no database, auth,
mail, object storage, Redis, or background job requirements.
