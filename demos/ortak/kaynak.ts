import type { IncomingMessage, ServerResponse } from "node:http";

const DEPO = "cenggroup8/cilgin-kurye";
const GITHUB = `https://github.com/${DEPO}`;
const YOL = "/github-kaynak";

export function githubKaynak(dosya: string, tanim: string): string {
  return `${YOL}?${new URLSearchParams({ dosya, tanim })}`;
}

export function kaynakSatiri(kod: string, tanim: string): number | undefined {
  const satirlar = kod.split("\n");
  const eslesir = (satir: string) => satir.trimStart().startsWith(tanim);
  const ilk = satirlar.findIndex(eslesir);
  return ilk >= 0 && !satirlar.slice(ilk + 1).some(eslesir) ? ilk + 1 : undefined;
}

export async function githubKaynakHttp(req: IncomingMessage, res: ServerResponse, yol: string): Promise<boolean> {
  if (yol !== YOL) return false;
  if (req.method !== "GET") {
    res.writeHead(405, { Allow: "GET" }).end();
    return true;
  }

  const { searchParams } = new URL(req.url ?? YOL, "http://localhost");
  const dosya = searchParams.get("dosya");
  const tanim = searchParams.get("tanim")?.trim();
  if (!dosya || !/^(?:[\w-]+\/)+[\w.-]+\.(?:ts|js|cpp)$/.test(dosya) || !tanim || tanim.length > 180) {
    res.writeHead(400).end();
    return true;
  }

  const arama = new URLSearchParams({ type: "code", q: `repo:${DEPO} path:${dosya} ${JSON.stringify(tanim)}` });
  let hedef = `https://github.com/search?${arama}`;
  try {
    const signal = AbortSignal.timeout(5000);
    const commit = await fetch(`https://api.github.com/repos/${DEPO}/commits/main`, {
      headers: { Accept: "application/vnd.github.sha" }, cache: "no-store", signal,
    });
    const sha = commit.ok ? (await commit.text()).trim() : "";
    if (/^[a-f0-9]{40}$/.test(sha)) {
      // Satırı bulduğumuz sürümü açarız. main yeni bir commit'e geçse de satır aynı koda gider.
      const dosyaCevabi = await fetch(`https://raw.githubusercontent.com/${DEPO}/${sha}/${dosya}`, { signal });
      const satir = dosyaCevabi.ok ? kaynakSatiri(await dosyaCevabi.text(), tanim) : undefined;
      if (satir !== undefined) hedef = `${GITHUB}/blob/${sha}/${dosya}#L${satir}`;
    }
  } catch {
    // GitHub kaynak dosyasına ulaşılamazsa aynı tanımı GitHub'da ara.
  }
  res.writeHead(302, { Location: hedef, "Cache-Control": "no-store" }).end();
  return true;
}
