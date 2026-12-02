import { notFound } from "next/navigation";
import { NoiseLab } from "./NoiseLab";

/** Development-only bench for the microphone clean-up engines. Not served in production. */
export default function NoiseLabPage() {
  if (process.env.NODE_ENV === "production") notFound();
  return <NoiseLab />;
}
