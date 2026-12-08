import { createWebhook } from './webhook.mjs';

Deno.serve(createWebhook({
  secret: Deno.env.get('MWJ_LINE_CHANNEL_SECRET'),
  token: Deno.env.get('MWJ_LINE_ACCESS_TOKEN'),
  allowedUser: Deno.env.get('MWJ_LINE_ALLOWED_USER_ID'),
  storeId: Deno.env.get('MWJ_LINE_STORE_ID'),
  dbUrl: Deno.env.get('SUPABASE_URL'),
  dbKey: Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'),
}));
