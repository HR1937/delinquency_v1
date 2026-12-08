import { config } from '../src/config';
import { VapiClient } from '../src/providers/vapi/VapiClient';
const result = await VapiClient.getAssistant();
if (!result.ok) { console.log(JSON.stringify({ connected: false, status: result.status, error: result.error })); process.exit(1); }
const a = result.data;
const tools = a.model?.tools || [];
console.log(JSON.stringify({ connected: true, assistantId: a.id, name: a.name, serverUrl: a.server?.url || a.serverUrl || null,
  serverMessages: a.serverMessages, tools: tools.map((t: any) => ({ id: t.id, type: t.type, name: t.function?.name, url: t.server?.url || null })), toolIds: a.model?.toolIds || [],
  publicBaseUrl: config.PUBLIC_BASE_URL, browserCallbackUrl: config.VAPI_QA_SERVER_URL || null }, null, 2));
