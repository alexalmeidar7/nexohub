import { describe, it, expect } from "vitest";
import { overallPercent, createRateTracker, detailLine, isWaiting, formatDuration, running } from "@/lib/activationProgress";

describe("progresso geral das operações do Plano A", () => {
  it("soma tabelas, mídias e verificação de 0 a 100 sem voltar atrás", () => {
    const steps = [
      { operation: "import", phase: "source", step: 1, steps: 40, done: 0, total: 10 },
      { operation: "import", phase: "source", step: 20, steps: 40, done: 5, total: 10 },
      { operation: "import", phase: "source", step: 40, steps: 40, done: 10, total: 10 },
      { operation: "import", phase: "media", done: 600, total: 1200 },
      { operation: "import", phase: "programs" },
      { operation: "import", phase: "verify", done: 50, total: 100 },
      { operation: "import", phase: "verified", finishedAt: 1 },
    ];
    const values = steps.map(overallPercent);
    expect(values[0]).toBe(0);
    expect(values.at(-1)).toBe(100);
    expect([...values].sort((a, b) => a - b)).toEqual(values);
  });
  it("mover banco usa copia e conferência como a maior parte", () => {
    expect(overallPercent({ operation: "move", phase: "move-copy", done: 50, total: 100 })).toBe(27);
    expect(overallPercent({ operation: "move", phase: "move-verify", done: 100, total: 100 })).toBe(92);
    expect(overallPercent({ operation: "move", phase: "moved", finishedAt: 1 })).toBe(100);
  });
  it("texto da etapa atual", () => {
    expect(detailLine({ phase: "source", step: 12, steps: 40, table: "roteiros" })).toBe("Copiando tabelas 12 de 40: roteiros");
    expect(detailLine({ phase: "media", done: 340, total: 1200 })).toBe("Baixando mídias 340 de 1.200");
  });
  it("tempo restante vem da média móvel dos últimos 30 s", () => {
    const t = createRateTracker();
    t.add(0, 0, 0);
    expect(t.remaining(0)).toBeNull();
    t.add(10_000, 10, 10_000_000);
    expect(Math.round(t.remaining(10)! / 1000)).toBe(90);
    // speed doubles: the old slow stretch leaves the window
    t.add(60_000, 30, 30_000_000);
    t.add(70_000, 50, 50_000_000);
    expect(Math.round(t.remaining(50)! / 1000)).toBe(25);
    expect(t.rates()!.bytesPerSecond).toBeGreaterThan(1_000_000);
    t.add(71_000, 5, 0); // a new operation restarts the measurement
    expect(t.remaining(5)).toBeNull();
  });
  it("60 s sem avanço mostra 'aguardando', e o resultado final não conta como em andamento", () => {
    const p = { phase: "source", updatedAt: 1000 };
    expect(isWaiting(p, 30_000)).toBe(false);
    expect(isWaiting(p, 61_000)).toBe(true);
    expect(isWaiting({ ...p, finishedAt: 2 }, 600_000)).toBe(false);
    expect(running({ phase: "failed" })).toBe(false);
    expect(formatDuration(125_000)).toBe("2 min 05 s");
  });
});
