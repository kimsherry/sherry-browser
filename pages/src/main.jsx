import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@chrome/tokens/uikit-tokens.css";
import "./styles.css";
import App from "./App.jsx";
import EmbeddedStartPage from "./EmbeddedStartPage.jsx";
import { isEmbedded } from "./firefox.js";
import { lang } from "./strings.js";

document.documentElement.lang = lang;

createRoot(document.getElementById("root")).render(
  <StrictMode>{isEmbedded() ? <EmbeddedStartPage /> : <App />}</StrictMode>,
);
