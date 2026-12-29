import { render, screen, waitFor } from "@testing-library/react";
import { expect, it } from "vitest";
import { portraitFrame } from "@/lib/portraitFrame";
import VmixNowBar, { categoryName, elapsedText } from "./VmixNowBar";
it("only the programme on air is bold and categories read naturally", () => {
  render(<VmixNowBar previous={{ nome: "Maratona (3)", horario_inicio: "17:00:00", horario_fim: "20:59:00" }} current={null} next={null} currentName="Maratona (4)" currentHours="21:00 às 23:59" progress={20} podcast={false} song={{ titulo: "Espresso", artista: "Sabrina" }}/>);
  expect(screen.getByText("Maratona (3)").tagName).toBe("SPAN"); expect(screen.getByText("Maratona (4)").tagName).toBe("STRONG"); expect(screen.getByText("17:00 às 20:59")).toBeTruthy();
  expect(categoryName("CAMERAS")).toBe("Câmeras"); expect(categoryName("STREAMING")).toBe("Streaming"); expect(categoryName("Meu Grupo")).toBe("Meu Grupo");
});
it("tells the time gone and keeps the old content while it leaves", async () => {
  expect([elapsedText("14:00 às 17:00", 17.3), elapsedText("14:00 às 17:00", 50), elapsedText("22:00 às 00:00", 100), elapsedText("", 10)]).toEqual(["31 min", "1h30", "2h00", ""]);
  const view = (titulo: string) => <VmixNowBar previous={null} current={null} next={null} currentName="Super Play" currentHours="14:00 às 17:00" progress={20} podcast={false} song={{ titulo, artista: "KATY PERRY" }}/>;
  const { container, rerender } = render(view("FIREWORK")); rerender(view("ROAR"));
  expect(container.querySelector(".vb-music .vb-out")?.textContent).toContain("FIREWORK"); expect(container.querySelector(".vb-music .vb-in")?.textContent).toContain("ROAR"); expect(container.querySelector(".vb-program .vb-out")).toBeNull();
  await waitFor(() => expect(container.querySelector(".vb-music .vb-out")).toBeNull(), { timeout: 1500 });
});
it("never cuts the top nor the sides of the presenter", () => {
  for (const [person, image, cut] of [[{ x: .2, y: .1, w: .5, h: .9 }, .8, true], [{ x: .4, y: .02, w: .2, h: .97 }, .5, true], [{ x: 0, y: .3, w: 1, h: .7 }, 1.6, true], [{ x: 0, y: 0, w: 1, h: 1 }, .7, false]] as const) {
    const ratio = 220 / 252, frame = portraitFrame(person, image, ratio, cut), size = frame.width / 100, at = (part: number) => frame.left / 100 + part * size, top = frame.top / 100 + person.y * size * ratio / image;
    expect(at(person.x)).toBeGreaterThanOrEqual(-1e-6); expect(at(person.x + person.w)).toBeLessThanOrEqual(1 + 1e-6); expect(top).toBeGreaterThanOrEqual(-1e-6); if (person.w * image / ratio < person.h) expect(top).toBeLessThan(.06);
  }
});
