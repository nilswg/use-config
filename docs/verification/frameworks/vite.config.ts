import { useConfig } from "@nilswg/use-config";

const site = useConfig<{ publicPath: string }>({ configName: "preview" });
export default { base: site.publicPath };
