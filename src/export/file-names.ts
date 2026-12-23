// SPDX-License-Identifier: GPL-3.0-only
/** File names that Windows takes, for the drawings of a project. Core spec section 8. */

const LIMIT = 120;
const RESERVED = /^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])$/i;

const trimEnds = (text: string) => text.replace(/^ +|[ .]+$/g, "");
/** Counts whole characters, so that none is cut in two. */
const cut = (text: string, limit: number) => trimEnds([...text].slice(0, limit).join(""));

/** One part of a file name, such as a bank name. Empty when nothing is left of it. */
export function safeName(name: string): string {
  const plain = cut(trimEnds(name.replace(/[\\/:*?"<>|\u0000-\u001f\u007f]|\p{Cs}/gu, "_")), LIMIT);
  return RESERVED.test(plain) ? `${plain}_` : plain;
}

export const projectPart = (projectName: string) => safeName(projectName) || "DUC-project";

/** "<project>_<bank>.dxf" for each bank, in the order given. A name already used, in any case, gets -2, -3 and so on. */
export function drawingFileNames(projectName: string, bankNames: readonly string[]): string[] {
  const taken = new Set<string>();
  return bankNames.map((bank) => {
    const whole = `${projectPart(projectName)}_${safeName(bank) || "bank"}`;
    let name = cut(whole, LIMIT);
    for (let i = 2; taken.has(name.toLowerCase()); i++) name = `${cut(whole, LIMIT - `-${i}`.length)}-${i}`;
    taken.add(name.toLowerCase());
    return `${name}.dxf`;
  });
}
