import {createRoot} from "react-dom/client";
import {MemoryRouter} from "react-router-dom";
import Workspace from "./components/LocalHouseMixWorkspace";
import "./index.css";

createRoot(document.getElementById("root")!).render(<MemoryRouter><Workspace/></MemoryRouter>);
