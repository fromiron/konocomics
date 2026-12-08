import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { serverFetch } from "nitro/app";

export async function readBuiltDetail(path: string): Promise<Response> {
  // Start's preview renderer runs before the Nitro public asset server is started.
  const clientOutput = process.env.TSS_CLIENT_OUTPUT_DIR;
  if (clientOutput && process.env.TSS_PRERENDERING === "true") {
    try {
      return new Response(await readFile(resolve(clientOutput, path), "utf8"));
    } catch (error) {
      if (error instanceof Error && "code" in error && error.code === "ENOENT")
        return new Response(null, { status: 404 });
      throw error;
    }
  }
  return serverFetch("/" + path);
}
