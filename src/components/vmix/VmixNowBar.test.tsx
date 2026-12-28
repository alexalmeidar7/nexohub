import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import VmixNowBar, { categoryName } from "./VmixNowBar";
it("only the programme on air is bold and categories read naturally", () => {
  render(<VmixNowBar previous={{ nome: "Maratona (3)", horario_inicio: "17:00:00", horario_fim: "20:59:00" }} current={null} next={null} currentName="Maratona (4)" currentHours="21:00 às 23:59" progress={20} podcast={false} song={{ titulo: "Espresso", artista: "Sabrina" }}/>);
  expect(screen.getByText("Maratona (3)").tagName).toBe("SPAN"); expect(screen.getByText("Maratona (4)").tagName).toBe("STRONG"); expect(screen.getByText("17:00 às 20:59")).toBeTruthy();
  expect(categoryName("CAMERAS")).toBe("Câmeras"); expect(categoryName("STREAMING")).toBe("Streaming"); expect(categoryName("Meu Grupo")).toBe("Meu Grupo");
});
