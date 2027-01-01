// SPDX-License-Identifier: GPL-3.0-only
/**
 * One line in place of the same warning for every conduit, column or bar.
 * The page and the report use it. A run still returns each warning by itself.
 */

/** Notes that leave the user nothing to correct: the result is only less certain. */
export const isAccuracyNote = (issue: { code: string }): boolean => issue.code === "AIR_GAP_RANGE" || issue.code === "IEC_ENVELOPE_SHAPE";

const AIR_GAP = /^((?:Reinforced: )?)Conduit (\S+) at x .*? in, depth [\d.]+ in: (.*?)\. (The \S+ air-gap correlation .*)$/;
const BAR = /^((?:Reinforced: )?)Bar (\S+) (cover is .*)$/;
const COLUMN = /^((?:Reinforced: )?)Column (\d+): (.*)$/;

interface Group {
  names: Set<string>;
  only: string;
  drops: number[];
  diameters: number[];
  /** The line for two or more of them. */
  line: (group: Group) => string;
  repeats: number;
}

const range = (values: number[], digits: number, unit: string) => {
  const [low, high] = [Math.min(...values).toFixed(digits), Math.max(...values).toFixed(digits)];
  return low === high ? `${low} ${unit}` : `${low} to ${high} ${unit}`;
};

export function groupMessages(messages: readonly string[]): string[] {
  const groups = new Map<string, Group>();
  const add = (key: string, name: string, message: string, line: Group["line"]): Group => {
    let group = groups.get(key);
    if (!group) groups.set(key, (group = { names: new Set(), only: message, drops: [], diameters: [], line, repeats: 0 }));
    group.names.add(name);
    group.repeats += 1;
    return group;
  };
  for (const message of messages) {
    const gap = AIR_GAP.exec(message);
    const bar = BAR.exec(message);
    const column = COLUMN.exec(message);
    if (gap) {
      const [, prefix, id, reasons, rest] = gap as unknown as string[];
      const group = add(`gap ${prefix} ${rest}`, id!, message, ({ names, drops, diameters }) => {
        const what = [
          diameters.length > 0 && `equivalent diameter ${range(diameters, 2, "in")}, under 1 in`,
          drops.length > 0 && `cable-to-duct drop ${range(drops, 1, "°C")}, far from 20 °C`,
        ].filter(Boolean).join("; ");
        return `${prefix}Conduit${names.size === 1 ? "" : "s"} ${[...names].join(", ")}: ${what}. ${rest}`;
      });
      const drop = /drop (-?[\d.]+) °C/.exec(reasons!);
      const diameter = /diameter ([\d.]+) in/.exec(reasons!);
      if (drop) group.drops.push(Number(drop[1]));
      if (diameter) group.diameters.push(Number(diameter[1]));
    } else if (bar) add(`bar ${bar[1]} ${bar[3]}`, bar[2]!, message, ({ names }) => `${bar[1]}Bars ${[...names].join(", ")}: ${bar[3]}`);
    else if (column) add(`column ${column[1]} ${column[3]}`, column[2]!, message, ({ names }) => `${column[1]}Columns ${[...names].join(", ")}: ${column[3]}`);
    else add(message, message, message, () => message);
  }
  return [...groups.values()].map((group) => (group.repeats === 1 ? group.only : group.names.size === 1 && !AIR_GAP.test(group.only) ? group.only : group.line(group)));
}
