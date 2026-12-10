import type { ScenarioEngine } from "./types";
import { bouquet } from "./bouquet/engine";
import { ganhhatohop } from "./ganhhatohop/engine";
import { moitinh } from "./moitinh/engine";

/**
 * Thêm kịch bản mới: viết engine (lib/scenarios/<id>/engine.ts), giao diện (app/_games/<id>),
 * thêm vào đây, thêm route chơi dưới app/(games-<id>)/g/<id>, và một dòng trong bảng `scenarios`.
 */
const engines: Record<string, ScenarioEngine> = { bouquet, ganhhatohop, moitinh };

export function getEngine(id: string): ScenarioEngine | null {
  return engines[id] ?? null;
}

export const engineIds = Object.keys(engines);
