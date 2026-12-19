import { useConfig } from "@nilswg/use-config";

const site = useConfig({ configName: "preview" });
export default { basePath: site.publicPath };
