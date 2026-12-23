export const plannerModules = ["day", "planner", "fixtures", "updates", "planning", "voice", "journey", "calendar-sync", "backup", "agent-availability", "web-config", "app"];
export const brandAssets = ["assets/planner-mark.svg", "assets/share-preview.png"];
export const plannerAssets = ["index.html", "styles.css", ...brandAssets, ...plannerModules.map(name => `${name}.mjs`)];

export function browserIndex(source, publicUrl = process.env.TIME_BLOCKING_SITE_URL) {
  if (!publicUrl) return source;
  const url = new URL(publicUrl);
  if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash) {
    throw new Error("TIME_BLOCKING_SITE_URL must be the public HTTPS address of your planner.");
  }
  if (!url.pathname.endsWith("/")) url.pathname += "/";
  const escapeAttribute = value => value.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;");
  const canonical = escapeAttribute(url.href);
  const image = escapeAttribute(new URL("./assets/share-preview.png", url).href);
  return source.replaceAll('content="./assets/share-preview.png"', `content="${image}"`)
    .replace("<!-- public-share-url -->", `<link rel="canonical" href="${canonical}">\n  <meta property="og:url" content="${canonical}">`);
}

export function browserConfig({ serverAssistant }) {
  const id = (process.env.GOOGLE_CALENDAR_CLIENT_ID || "").trim();
  if (id && !/^[a-z\d_-]+\.apps\.googleusercontent\.com$/i.test(id)) {
    throw new Error("GOOGLE_CALENDAR_CLIENT_ID must be the public OAuth web client ID.");
  }
  return `export const googleClientId = ${JSON.stringify(id)};\nexport const serverAssistant = ${serverAssistant};\n`;
}
