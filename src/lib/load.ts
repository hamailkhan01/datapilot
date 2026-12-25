import { loadCsv, loadSample } from "./db/datasets";

export const loadSource = (b: { dataset?: string; csv?: string; csvName?: string; asOf?: string }) => (b.dataset ? loadSample(b.dataset, b.asOf) : loadCsv(b.csv!, b.csvName || "Uploaded data"));
