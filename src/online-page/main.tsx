import "@/styles/fonts.css";
import "@/index.css";
import "./online.css";
import { createRoot } from "react-dom/client";
// Before any screen is loaded: they use the station's database, never the old cloud.
(window as { __houseMixOnline?: boolean }).__houseMixOnline = true;
void import("./OnlineApp").then(({ default: App }) => createRoot(document.getElementById("root")!).render(<App/>));
