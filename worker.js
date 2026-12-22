const DB_URL = "https://alo-motorista-app-default-rtdb.firebaseio.com";
const PROJECT_ID = "alo-motorista-app";
const ALLOWED_ORIGIN = "https://marcosilva502-cdm.github.io";

let cachedAccessToken = null;
let cachedAccessTokenUntil = 0;

function b64url(input) {
  const bytes = typeof input === "string" ? new TextEncoder().encode(input) : input;
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function pemToBytes(pem) {
  const body = pem.replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----|\s/g, "");
  const binary = atob(body);
  return Uint8Array.from(binary, c => c.charCodeAt(0));
}

async function getGoogleAccessToken(env) {
  if (cachedAccessToken && Date.now() < cachedAccessTokenUntil) return cachedAccessToken;
  if (!env.FIREBASE_SERVICE_ACCOUNT) throw new Error("Secret FIREBASE_SERVICE_ACCOUNT não configurado.");
  const sa = JSON.parse(env.FIREBASE_SERVICE_ACCOUNT);
  const now = Math.floor(Date.now() / 1000);
  const header = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claim = b64url(JSON.stringify({
    iss: sa.client_email,
    scope: "https://www.googleapis.com/auth/firebase.messaging https://www.googleapis.com/auth/firebase.database",
    aud: sa.token_uri || "https://oauth2.googleapis.com/token",
    iat: now,
    exp: now + 3600
  }));
  const unsigned = header + "." + claim;
  const key = await crypto.subtle.importKey(
    "pkcs8", pemToBytes(sa.private_key),
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]
  );
  const signature = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(unsigned));
  const assertion = unsigned + "." + b64url(new Uint8Array(signature));
  const response = await fetch(sa.token_uri || "https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion })
  });
  const data = await response.json();
  if (!response.ok || !data.access_token) throw new Error("Falha ao autenticar no Google: " + (data.error_description || data.error || response.status));
  cachedAccessToken = data.access_token;
  cachedAccessTokenUntil = Date.now() + Math.max(60, (data.expires_in || 3600) - 120) * 1000;
  return cachedAccessToken;
}

async function dbRequest(env, path, method, body) {
  const token = await getGoogleAccessToken(env);
  const url = DB_URL + "/" + path.replace(/^\/+/, "") + ".json";
  const response = await fetch(url, {
    method: method || "GET",
    headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new Error("Firebase Database respondeu " + response.status + ": " + JSON.stringify(data));
  return data;
}

function corsHeaders(origin) {
  return {
    "Access-Control-Allow-Origin": origin === ALLOWED_ORIGIN ? ALLOWED_ORIGIN : ALLOWED_ORIGIN,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Vary": "Origin"
  };
}

function json(data, status, origin) {
  return new Response(JSON.stringify(data), {
    status: status || 200,
    headers: { "Content-Type": "application/json; charset=utf-8", ...corsHeaders(origin) }
  });
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin") || "";
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders(origin) });
    if (origin !== ALLOWED_ORIGIN) return json({ ok: false, error: "Origem não autorizada." }, 403, origin);
    if (request.method !== "POST") return json({ ok: false, error: "Use POST." }, 405, origin);

    const path = new URL(request.url).pathname;
    try {
      const payload = await request.json();
      if (path === "/register") {
        const token = String(payload.token || "").trim();
        if (token.length < 50 || token.length > 4096) return json({ ok: false, error: "Token inválido." }, 400, origin);
        await dbRequest(env, "mps_buscas_entregas/fcmTokens/admin", "PUT", { token, updatedAt: new Date().toISOString() });
        return json({ ok: true, message: "Aparelho registrado para notificações." }, 200, origin);
      }

      if (path === "/notify") {
        const order = payload.order;
        if (!order || !order.code) return json({ ok: false, error: "Pedido inválido." }, 400, origin);
        const safeCode = String(order.code).replace(/[^a-zA-Z0-9_-]/g, "_");
        const savedOrder = await dbRequest(env, "mps_buscas_entregas/orders/" + safeCode, "GET");
        if (!savedOrder) return json({ ok: false, error: "Pedido ainda não foi salvo no Firebase." }, 409, origin);
        const sent = await dbRequest(env, "mps_buscas_entregas/notified/" + safeCode, "GET");
        if (sent) return json({ ok: true, duplicate: true, message: "Este pedido já gerou notificação." }, 200, origin);
        const registration = await dbRequest(env, "mps_buscas_entregas/fcmTokens/admin", "GET");
        if (!registration || !registration.token) return json({ ok: false, error: "Nenhum celular registrado para receber notificações." }, 404, origin);
        const accessToken = await getGoogleAccessToken(env);
        const fcm = await fetch("https://fcm.googleapis.com/v1/projects/" + PROJECT_ID + "/messages:send", {
          method: "POST",
          headers: { Authorization: "Bearer " + accessToken, "Content-Type": "application/json" },
          body: JSON.stringify({ message: {
            token: registration.token,
            notification: {
              title: "Novo pedido MPS",
              body: "Pedido " + String(savedOrder.code) + " recebido. Toque para abrir o aplicativo."
            },
            webpush: { fcmOptions: { link: "https://marcosilva502-cdm.github.io/mps-busca-entregas/" } }
          }})
        });
        const fcmData = await fcm.json().catch(() => null);
        if (!fcm.ok) return json({ ok: false, error: "FCM falhou: " + JSON.stringify(fcmData) }, 502, origin);
        await dbRequest(env, "mps_buscas_entregas/notified/" + safeCode, "PUT", { sentAt: new Date().toISOString() });
        return json({ ok: true, message: "Notificação enviada." }, 200, origin);
      }
      return json({ ok: false, error: "Rota não encontrada." }, 404, origin);
    } catch (error) {
      return json({ ok: false, error: error && error.message ? error.message : String(error) }, 500, origin);
    }
  }
};
