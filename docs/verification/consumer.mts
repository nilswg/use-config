import { useConfig, ProcessVariable, type UseConfigOptions } from "@nilswg/use-config";

const options: UseConfigOptions = { configName: "dev" };
const mode: string = useConfig<{ MODE: string }>(options).MODE;
const name: string | undefined = ProcessVariable().get("c");
