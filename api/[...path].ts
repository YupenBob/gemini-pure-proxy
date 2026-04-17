/**
 * Gemini Pure Proxy - No key management, just forward requests
 * POST /v1/models → gemini.googleapis.com/v1/models
 * POST /v1/chat/completions → generativelanguage.googleapis.com/v1beta/models/...:generateContent
 */
import type { VercelRequest, VercelResponse } from '@vercel/node';

const GEMINI_BASE = 'https://generativelanguage.googleapis.com';
const VERSON = 'v1beta';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const { method, headers, body, query } = req;

  // CORS
  if (method === 'OPTIONS') {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, x-goog-api-key, x-goog-api-client, bearer');
    res.status(200).end();
    return;
  }

  // Extract API key - from query param or Authorization header
  const apiKey = (query.key as string) || 
    (headers['authorization'] || '').replace(/^Bearer\s+/i, '') ||
    (headers['x-goog-api-key'] as string) ||
    process.env.GEMINI_API_KEY;

  if (!apiKey) {
    res.status(401).json({ error: { message: 'API key required. Pass ?key=YOUR_KEY or Authorization: Bearer YOUR_KEY' } });
    return;
  }

  // Build path: /v1/models or /v1/chat/completions
  const path = query.path as string || 'chat/completions';
  const cleanPath = path.replace(/^\/+/, '');

  // Determine target URL
  let targetUrl: string;
  let upstreamBody: any = body;

  if (cleanPath === 'models') {
    // List models - use models endpoint
    targetUrl = `${GEMINI_BASE}/${VERSON}/models?key=${apiKey}`;
  } else if (cleanPath === 'chat/completions') {
    // Convert OpenAI format to Gemini format
    const modelId = body?.model || 'gemini-2.0-flash';
    targetUrl = `${GEMINI_BASE}/${VERSON}/models/${modelId}:generateContent?key=${apiKey}`;
    upstreamBody = convertToGemini(body);
  } else {
    // Pass through - treat path as Gemini endpoint
    targetUrl = `${GEMINI_BASE}/${VERSON}/${cleanPath}?key=${apiKey}`;
  }

  // Forward request
  try {
    const upstreamHeaders: Record<string, string> = {
      'Content-Type': 'application/json',
    };

    const fetchOptions: RequestInit = {
      method,
      headers: upstreamHeaders,
    };

    if (body && method !== 'GET') {
      fetchOptions.body = JSON.stringify(upstreamBody);
    }

    const response = await fetch(targetUrl, fetchOptions);
    const responseText = await response.text();

    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, x-goog-api-key');

    try {
      const jsonData = JSON.parse(responseText);
      // Convert Gemini response back to OpenAI format if it was a chat/completions request
      if (cleanPath === 'chat/completions') {
        res.status(response.status).json(convertFromGemini(jsonData, body?.model || 'gemini-2.0-flash'));
      } else {
        res.status(response.status).json(jsonData);
      }
    } catch {
      res.status(response.status).send(responseText);
    }
  } catch (err: any) {
    res.status(502).json({ error: { message: err.message } });
  }
}

function convertToGemini(openAIBody: any): any {
  if (!openAIBody) return {};
  
  const messages = openAIBody.messages || [];
  
  // Build contents array from messages
  const contents = [];
  for (const msg of messages) {
    if (msg.role === 'system') {
      // Gemini uses system instruction, handled separately
      continue;
    }
    const role = msg.role === 'assistant' ? 'model' : 'user';
    contents.push({
      role,
      parts: [{ text: msg.content || '' }]
    });
  }

  const generationConfig: any = {};
  if (openAIBody.temperature !== undefined) generationConfig.temperature = openAIBody.temperature;
  if (openAIBody.max_tokens !== undefined) generationConfig.maxOutputTokens = openAIBody.max_tokens;
  if (openAIBody.top_p !== undefined) generationConfig.topP = openAIBody.top_p;
  if (openAIBody.top_k !== undefined) generationConfig.topK = openAIBody.top_k;

  const req: any = { contents };
  if (Object.keys(generationConfig).length > 0) {
    req.generationConfig = generationConfig;
  }
  if (openAIBody.system_instruction) {
    req.systemInstruction = { parts: [{ text: openAIBody.system_instruction }] };
  }

  return req;
}

function convertFromGemini(geminiResponse: any, model: string): any {
  // Extract text from Gemini response
  const candidates = geminiResponse.candidates || [];
  const parts = candidates[0]?.content?.parts || [];
  const text = parts.map((p: any) => p.text || '').join('');

  return {
    id: `gemini-${Date.now()}`,
    object: 'chat.completion',
    created: Math.floor(Date.now() / 1000),
    model,
    choices: [{
      index: 0,
      message: { role: 'assistant', content: text },
      finish_reason: candidates[0]?.finishReason || 'stop',
    }],
    usage: geminiResponse.usageMetadata ? {
      prompt_tokens: geminiResponse.usageMetadata.promptTokenCount,
      completion_tokens: geminiResponse.usageMetadata.candidatesTokenCount,
      total_tokens: geminiResponse.usageMetadata.totalTokenCount,
    } : undefined,
  };
}
