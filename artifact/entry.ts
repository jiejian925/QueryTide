import "./server.mjs";
import { cloud } from "./browser";
(window as any).querytide = cloud;
require("./main");
