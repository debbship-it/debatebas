const http = require("http");
const fs = require("fs");
const path = require("path");
const url = require("url");

const PORT = process.env.PORT || 3000;
const ADMIN_KEY = process.env.ADMIN_KEY || "debate2026"; // Cambia tu clave aquí

let state = {
  phase: "closed", // "closed" | "i" | "f"
  qdone: 0,
  votes: { i: {}, f: {} }, // { vid: 0|1|2 }
  questions: [], // { id, vid, text, to, used }
  shown: null,
  to: "any"
};

function getCounts(phase) {
  const c = [0, 0, 0];
  Object.values(state.votes[phase] || {}).forEach(v => {
    if (v === 0 || v === 1 || v === 2) c[v]++;
  });
  return c;
}

function sendJSON(res, code, data) {
  res.writeHead(code, {
    "Content-Type": "application/json; charset=utf-8",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type"
  });
  res.end(JSON.stringify(data));
}

function serveFile(res, filePath, contentType) {
  fs.readFile(filePath, (err, content) => {
    if (err) {
      res.writeHead(404);
      res.end("Archivo no encontrado");
      return;
    }
    res.writeHead(200, { "Content-Type": contentType + "; charset=utf-8" });
    res.end(content);
  });
}

const server = http.createServer((req, res) => {
  const parsed = url.parse(req.url, true);
  const pathname = parsed.pathname;

  if (req.method === "OPTIONS") {
    res.writeHead(204, {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type"
    });
    return res.end();
  }

  // API GET (polling público y de la moderadora)
  if (pathname === "/api" && req.method === "GET") {
    const key = parsed.query.key;
    const isAdmin = key && key === ADMIN_KEY;
    if (isAdmin) {
      return sendJSON(res, 200, {
        admin: true,
        phase: state.phase,
        qdone: state.qdone,
        counts: { i: getCounts("i"), f: getCounts("f") },
        questions: state.questions,
        shown: state.shown,
        to: state.to
      });
    }
    return sendJSON(res, 200, {
      admin: false,
      phase: state.phase,
      qdone: state.qdone
    });
  }

  // API POST (votos, preguntas y acciones de admin)
  if (pathname === "/api" && req.method === "POST") {
    let body = "";
    req.on("data", chunk => (body += chunk));
    req.on("end", () => {
      let data = {};
      try {
        data = JSON.parse(body || "{}");
      } catch (e) {
        return sendJSON(res, 400, { error: "JSON inválido" });
      }

      if (data.action === "vote") {
        if (state.phase !== data.phase || (data.phase !== "i" && data.phase !== "f")) {
          return sendJSON(res, 400, { error: "La votación está cerrada." });
        }
        state.votes[data.phase][data.vid] = data.choice;
        return sendJSON(res, 200, { ok: true });
      }

      if (data.action === "question") {
        if (state.qdone || state.phase === "f") {
          return sendJSON(res, 400, { error: "Ya no se reciben preguntas." });
        }
        const text = String(data.text || "").trim().slice(0, 280);
        if (!text) return sendJSON(res, 400, { error: "Pregunta vacía" });
        const existing = state.questions.find(q => q.vid === data.vid);
        if (existing) {
          existing.text = text;
          existing.to = data.to || "any";
          existing.used = false;
        } else {
          state.questions.push({
            id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
            vid: data.vid,
            text,
            to: data.to || "any",
            used: false
          });
        }
        return sendJSON(res, 200, { ok: true });
      }

      if (data.action === "admin") {
        if (data.key !== ADMIN_KEY) {
          return sendJSON(res, 403, { error: "Clave incorrecta", admin: false });
        }
        if (data.op === "phase") {
          state.phase = data.phase;
          if (data.phase === "f") state.qdone = 1;
        } else if (data.op === "reset") {
          if (data.phase === "i" || data.phase === "f") {
            state.votes[data.phase] = {};
          }
        } else if (data.op === "clearQuestions") {
          state.questions = [];
          state.shown = null;
        } else if (data.op === "project") {
          state.shown = data.text;
          state.to = data.to || "any";
        } else if (data.op === "used") {
          const q = state.questions.find(x => x.id === data.id);
          if (q) q.used = true;
        } else if (data.op === "hide") {
          state.shown = null;
        }
        return sendJSON(res, 200, { ok: true });
      }

      return sendJSON(res, 400, { error: "Acción desconocida" });
    });
    return;
  }

  // Archivos estáticos
  if (pathname === "/panel" || pathname === "/panel.html") {
    return serveFile(res, path.join(__dirname, "panel.html"), "text/html");
  }
  if (pathname === "/" || pathname === "/index.html") {
    return serveFile(res, path.join(__dirname, "index.html"), "text/html");
  }

  res.writeHead(404);
  res.end("No encontrado");
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`Debate listo en http://localhost:${PORT}`);
  console.log(`Panel de moderadora en http://localhost:${PORT}/panel`);
  console.log(`Clave actual: ${ADMIN_KEY}`);
});
