# Gemini Pure Proxy

纯透传，不做任何处理。直接转发请求到 Google Gemini API。

## 使用方式

```
POST /v1/chat/completions?key=YOUR_GEMINI_API_KEY
Authorization: Bearer YOUR_GEMINI_API_KEY
```

## 环境变量（可选）
`GEMINI_API_KEY` - 默认 API Key

## Vercel 部署
Import GitHub repo → Vercel → 设置环境变量 → Deploy
