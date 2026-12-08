export type AiProviderKind = "openai-compatible" | "local-openai-compatible";

export type AiServiceProfile = {
  id: string;
  name: string;
  provider: AiProviderKind;
  baseUrl: string;
  model: string;
};

export type AiServiceIndex = {
  profiles: AiServiceProfile[];
  defaultProfileId: string | null;
};

export type AiServiceCredentials = {
  profile: AiServiceProfile;
  apiKey: string;
};
