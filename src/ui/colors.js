// Lane colors: twelve per theme, blue first (lane 0, usually main).
import { inkOn } from "../lib/color.js";
import { isDark } from "./dom.js";

const DARK = ["#4c9dff", "#3fcf6b", "#d06bff", "#f0b429", "#22c7d6", "#ff5f6b", "#8a8dff", "#a3d93b", "#ff7ac0", "#ff9248", "#2fd0a5", "#c9a17a"];
const LIGHT = ["#1a6fe0", "#1a8f3c", "#a32fd1", "#a87300", "#0b8794", "#d1293d", "#5558d9", "#5f8a00", "#cf3a8b", "#c85a00", "#0a8a6a", "#8a6238"];

export const laneColor = (n) => (isDark() ? DARK : LIGHT)[((Number(n) % 12) + 12) % 12];
export const inkFor = (fill) => inkOn(fill, "#101214", "#ffffff");
