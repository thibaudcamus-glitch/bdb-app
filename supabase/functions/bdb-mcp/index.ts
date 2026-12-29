// Connecteur BDB pour Claude (serveur MCP, transport HTTP « streamable », réponses JSON).
// URL personnelle : /functions/v1/bdb-mcp/<jeton> ; le jeton est créé par le testeur dans l'application.
import { createClient } from "npm:@supabase/supabase-js@2";

const SB = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "content-type, mcp-session-id, mcp-protocol-version, authorization", "Access-Control-Allow-Methods": "POST, GET, OPTIONS, DELETE" };
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...CORS, "Content-Type": "application/json" } });

const INSTR = "Connecteur de l'application BDB Travaux Publics. Quand l'utilisateur dit « traite mes demandes BDB » (ou équivalent), appelle demandes_bdb, fais chaque analyse demandée en suivant sa consigne à la lettre, puis renvoie le JSON obtenu avec envoyer_resultat_bdb. Le résultat s'affiche alors directement dans l'application BDB. N'invente aucune information absente des pièces.";

const TOOLS = [
  { name: "demandes_bdb", title: "Demandes d'analyse en attente (BDB)",
    description: "Liste les demandes d'analyse IA envoyées depuis l'application BDB par l'utilisateur et encore en attente (revue de contrat, lecture de pièce du marché, actions d'un compte rendu). Chaque demande contient sa consigne complète, le texte des pièces et le format JSON attendu.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true } },
  { name: "envoyer_resultat_bdb", title: "Envoyer un résultat à l'application BDB",
    description: "Envoie le résultat d'une demande à l'application BDB, où il s'affiche aussitôt. « resultat » est l'objet JSON exactement au format demandé par la consigne de la demande.",
    inputSchema: { type: "object", properties: { id: { type: "string", description: "Identifiant de la demande (donné par demandes_bdb)" }, resultat: { type: "object", description: "Objet JSON au format demandé" } }, required: ["id", "resultat"] } },
];

async function sha256(t: string) {
  const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t));
  return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
}

async function userOf(token: string): Promise<{ id: string; nom: string } | null> {
  if (!/^[0-9a-f]{48}$/.test(token)) return null;
  const { data } = await SB.from("mcp_tokens").select("user_id").eq("token_hash", await sha256(token)).maybeSingle();
  if (!data) return null;
  const { data: p } = await SB.from("profils").select("nom,beta").eq("id", data.user_id).maybeSingle();
  if (!p?.beta) return null;
  SB.from("mcp_tokens").update({ last_used: new Date().toISOString() }).eq("user_id", data.user_id).then(() => {});
  return { id: data.user_id, nom: p.nom };
}

const text = (t: string, isError = false) => ({ content: [{ type: "text", text: t }], ...(isError ? { isError: true } : {}) });

async function call(u: { id: string; nom: string }, name: string, args: any) {
  if (name === "demandes_bdb") {
    const since = new Date(Date.now() - 36 * 3600e3).toISOString();
    const { data, error } = await SB.from("ia_demandes").select("id,titre,created_at,prompt").eq("user_id", u.id).eq("statut", "attente").gte("created_at", since).order("created_at");
    if (error) return text("Lecture impossible : " + error.message, true);
    if (!data?.length) return text(`Aucune demande en attente pour ${u.nom}. Dans l'application BDB, cliquez sur un bouton d'analyse IA (revue de contrat, lecture de pièce, compte rendu) puis redemandez.`);
    return text(`${data.length} demande(s) en attente pour ${u.nom}. Traite-les une par une et envoie chaque résultat avec envoyer_resultat_bdb.\n\n` +
      data.map((d) => `=== DEMANDE ${d.id} · ${d.titre} · envoyée le ${new Date(d.created_at).toLocaleString("fr-FR", { timeZone: "Europe/Paris" })} ===\n${d.prompt}`).join("\n\n"));
  }
  if (name === "envoyer_resultat_bdb") {
    const id = String(args?.id || "");
    let r = args?.resultat;
    if (typeof r === "string") { try { r = JSON.parse(r); } catch { return text("« resultat » doit être un objet JSON.", true); } }
    if (!r || typeof r !== "object" || Array.isArray(r)) return text("« resultat » doit être un objet JSON.", true);
    if (JSON.stringify(r).length > 200000) return text("Résultat trop volumineux.", true);
    const { data, error } = await SB.from("ia_demandes").update({ statut: "fait", resultat: r, answered_at: new Date().toISOString() })
      .eq("id", id).eq("user_id", u.id).eq("statut", "attente").select("titre");
    if (error) return text("Envoi impossible : " + error.message, true);
    if (!data?.length) return text("Demande introuvable, déjà traitée ou annulée. Rappelle demandes_bdb pour la liste à jour.", true);
    return text(`Résultat envoyé : « ${data[0].titre} » s'affiche maintenant dans l'application BDB. L'utilisateur doit le relire avant de l'enregistrer.`);
  }
  return text("Outil inconnu : " + name, true);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  const token = new URL(req.url).pathname.split("/").filter(Boolean).pop() || "";
  if (req.method !== "POST") return new Response("Méthode non prise en charge", { status: 405, headers: { ...CORS, Allow: "POST" } });
  const u = await userOf(token);
  if (!u) return json({ jsonrpc: "2.0", id: null, error: { code: -32001, message: "Lien de connecteur BDB invalide ou révoqué : générez-en un nouveau dans l'application." } }, 403);
  let body: any;
  try { body = await req.json(); } catch { return json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "JSON invalide" } }, 400); }
  const one = async (m: any) => {
    if (!m || m.id === undefined || m.id === null) return null; // notification
    const ok = (result: unknown) => ({ jsonrpc: "2.0", id: m.id, result });
    switch (m.method) {
      case "initialize": return ok({ protocolVersion: m.params?.protocolVersion || "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "bdb", title: "BDB Travaux Publics", version: "1.0.0" }, instructions: INSTR });
      case "ping": return ok({});
      case "tools/list": return ok({ tools: TOOLS });
      case "tools/call": return ok(await call(u, m.params?.name, m.params?.arguments || {}));
      case "resources/list": return ok({ resources: [] });
      case "prompts/list": return ok({ prompts: [] });
      default: return { jsonrpc: "2.0", id: m.id, error: { code: -32601, message: "Méthode inconnue : " + m.method } };
    }
  };
  if (Array.isArray(body)) { const out = (await Promise.all(body.map(one))).filter(Boolean); return out.length ? json(out) : new Response(null, { status: 202, headers: CORS }); }
  const r = await one(body);
  return r ? json(r) : new Response(null, { status: 202, headers: CORS });
});
