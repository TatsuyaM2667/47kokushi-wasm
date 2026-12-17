import assert from "node:assert/strict";
import test from "node:test";
import { erasOf, yearsOf } from "../src/flag-era.ts";

test("旗の名前の年を読み取り、使われていた時代に分ける", () => {
  assert.deepEqual(yearsOf("Flag of Germany (1867–1918).svg"), [1867, 1918]);
  assert.deepEqual(yearsOf("Flag of X 1890-95"), [1890, 1895]);
  assert.deepEqual(yearsOf("Flag of Armenia 1918"), [1918, 1918]);
  assert.equal(yearsOf("Flag of Canada (3-2)"), null);
  assert.deepEqual(erasOf("Flag of Germany (1867–1918)"), ["革命〜19世紀（1789〜1913）", "第一次世界大戦"]);
  assert.deepEqual(erasOf("Flag of Italy (1861–1946)"), ["革命〜19世紀（1789〜1913）", "第一次世界大戦", "第二次世界大戦", "戦後・現代"]);
  assert.ok(!erasOf("Flag of Germany (1935–1945)").includes("第一次世界大戦"));
  assert.ok(erasOf("Flag of Hejaz (1917)").includes("第一次世界大戦"));
  assert.ok(erasOf("Belgium", "flags/iso-BE.svg").includes("第一次世界大戦"));
  assert.ok(!erasOf("India", "flags/iso-IN.svg").includes("第二次世界大戦"));
});
