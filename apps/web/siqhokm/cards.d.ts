// Version 0.1.0 publishes an ESM build without its declared type file.
declare module "@letele/playing-cards" {
  import type { ComponentType, SVGProps } from "react";
  const cards: Record<string, ComponentType<SVGProps<SVGSVGElement>>>;
  export = cards;
}
