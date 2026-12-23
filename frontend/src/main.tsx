import { createRoot } from "react-dom/client";
import "@fontsource/atkinson-hyperlegible/latin-400.css";
import "@fontsource/atkinson-hyperlegible/latin-700.css";
import "@fontsource/courier-prime/latin-400.css";
import "./clinic.css";
import { App } from "./App.tsx";

createRoot(document.getElementById("root")!).render(<App />);
