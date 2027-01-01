import {
  Button,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  FormInput,
} from "@ngriffin_uk/polychat-component-ui";
import { ExternalLink } from "lucide-react";
import { useState } from "react";

export interface ProviderCredentialsInput {
  apiKey: string;
  secretKey?: string;
  configuration?: Record<string, string>;
}

export interface ProviderApiKeyModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  providerId: string;
  providerName: string;
  configurationFields?: Array<{
    key: string;
    label: string;
    type: "text" | "password";
    required?: boolean;
    placeholder?: string;
    description?: string;
    helpText?: string;
    helpUrl?: string;
    helpLinkLabel?: string;
  }>;
  configurationValues?: Record<string, string>;
  hasStoredCredentials?: boolean;
  webhookUrl?: string;
  helpUrl?: string;
  helpLinkLabel?: string;
  onDelete?: () => void;
  isDeleting?: boolean;
  isSubmitting?: boolean;
  onSubmit: (credentials: ProviderCredentialsInput) => Promise<void>;
}

const EMPTY_CONFIGURATION_VALUES: Record<string, string> = {};
const EMPTY_CONFIGURATION_FIELDS: NonNullable<ProviderApiKeyModalProps["configurationFields"]> = [];

export function ProviderApiKeyModal({
  open,
  onOpenChange,
  providerId,
  providerName,
  configurationFields = EMPTY_CONFIGURATION_FIELDS,
  configurationValues: initialConfigurationValues = EMPTY_CONFIGURATION_VALUES,
  hasStoredCredentials = false,
  webhookUrl,
  helpUrl,
  helpLinkLabel,
  onDelete,
  isDeleting = false,
  isSubmitting = false,
  onSubmit,
}: ProviderApiKeyModalProps) {
  const [apiKey, setApiKey] = useState("");
  const [secretKey, setSecretKey] = useState("");
  const [configurationValues, setConfigurationValues] = useState<Record<string, string>>({});
  const [prevOpen, setPrevOpen] = useState(open);
  const [prevInitialConfigurationValues, setPrevInitialConfigurationValues] = useState(
    initialConfigurationValues,
  );

  if (prevOpen !== open || prevInitialConfigurationValues !== initialConfigurationValues) {
    setPrevOpen(open);
    setPrevInitialConfigurationValues(initialConfigurationValues);

    if (open) {
      setApiKey("");
      setSecretKey("");
      setConfigurationValues(initialConfigurationValues);
    } else {
      setApiKey("");
      setSecretKey("");
      setConfigurationValues({});
    }
  }

  const updateConfigurationValue = (key: string, value: string) => {
    setConfigurationValues((previous) => ({
      ...previous,
      [key]: value,
    }));
  };

  const isAwsProvider =
    providerName.toLowerCase() === "polly" ||
    providerName.toLowerCase() === "bedrock" ||
    providerId === "dynamodb-vectors";
  const usesConfigurationFields = configurationFields.length > 0;
  const requiresSecretKey = isAwsProvider;

  const hasMissingRequiredConfiguration = configurationFields.some(
    (field) =>
      field.required &&
      !(hasStoredCredentials && field.type === "password") &&
      !configurationValues[field.key]?.trim(),
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    const providerApiKey = usesConfigurationFields
      ? configurationValues.accountSid ||
        configurationValues.accessKeyId ||
        configurationValues.apiKey ||
        ""
      : apiKey;
    const providerSecretKey = usesConfigurationFields
      ? configurationValues.authToken || configurationValues.secretAccessKey || undefined
      : isAwsProvider
        ? secretKey
        : undefined;
    const configuration = usesConfigurationFields ? configurationValues : undefined;

    try {
      await onSubmit({
        apiKey: providerApiKey,
        secretKey: providerSecretKey,
        configuration,
      });
      setApiKey("");
      setSecretKey("");
      setConfigurationValues({});
      onOpenChange(false);
    } catch (error) {
      console.error("Failed to store API key:", error);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange} width="500px">
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Configure {providerName}</DialogTitle>
        </DialogHeader>

        <form
          onSubmit={(event) => {
            void handleSubmit(event);
          }}
          className="space-y-4"
        >
          <p className="text-sm text-muted-foreground">
            {usesConfigurationFields
              ? `Enter the required connection details for ${providerName}.`
              : isAwsProvider
                ? `Enter your AWS Access Key ID and Secret Access Key for ${providerName}.`
                : `Enter your API key for ${providerName}.`}{" "}
            We will encrypt and store your credentials securely. You can remove them at any time.
          </p>

          {usesConfigurationFields ? (
            configurationFields.map((field) => (
              <div key={field.key} className="space-y-1">
                <FormInput
                  id={`provider-${providerId}-${field.key}`}
                  type={field.type}
                  autoComplete="off"
                  value={configurationValues[field.key] ?? ""}
                  onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                    updateConfigurationValue(field.key, e.target.value)
                  }
                  placeholder={field.placeholder}
                  label={field.label}
                  description={
                    hasStoredCredentials && field.type === "password"
                      ? `${field.description ?? "This secret is already stored."} Leave blank to keep the saved value.`
                      : field.description
                  }
                  required={field.required && !(hasStoredCredentials && field.type === "password")}
                  disabled={isSubmitting}
                />
                {(field.helpText || field.helpUrl) && (
                  <p className="text-xs text-muted-foreground">
                    {field.helpText}{" "}
                    {field.helpUrl && (
                      <a
                        href={field.helpUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 hover:text-foreground"
                      >
                        {field.helpLinkLabel ?? "Learn more"}
                        <ExternalLink className="size-3" />
                      </a>
                    )}
                  </p>
                )}
              </div>
            ))
          ) : (
            <>
              <FormInput
                id={`provider-${providerId}-api-key`}
                type="password"
                autoComplete="off"
                value={apiKey}
                onChange={(e: React.ChangeEvent<HTMLInputElement>) => setApiKey(e.target.value)}
                placeholder={isAwsProvider ? "Enter your AWS Access Key ID" : "Enter your API key"}
                label={isAwsProvider ? "AWS Access Key ID" : "API Key"}
                required
                disabled={isSubmitting}
              />
              {helpUrl && !isAwsProvider && (
                <p className="text-xs text-muted-foreground">
                  Create an API key in your {providerName} dashboard or console.{" "}
                  <a
                    href={helpUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 hover:text-foreground"
                  >
                    {helpLinkLabel ?? "Documentation"}
                    <ExternalLink className="size-3" />
                  </a>
                </p>
              )}
            </>
          )}

          {!usesConfigurationFields && requiresSecretKey && (
            <>
              <FormInput
                id={`provider-${providerId}-secret-key`}
                type="password"
                autoComplete="off"
                value={secretKey}
                onChange={(e: React.ChangeEvent<HTMLInputElement>) => setSecretKey(e.target.value)}
                placeholder="Enter your AWS Secret Access Key"
                label="AWS Secret Access Key"
                required
                disabled={isSubmitting}
              />
              <p className="text-xs text-muted-foreground">
                Create an IAM access key with permissions for this service.{" "}
                <a
                  href="https://docs.aws.amazon.com/IAM/latest/UserGuide/id_credentials_access-keys.html"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 hover:text-foreground"
                >
                  AWS access keys docs
                  <ExternalLink className="size-3" />
                </a>
              </p>
            </>
          )}

          {webhookUrl && (
            <FormInput
              id={`provider-${providerId}-webhook-url`}
              type="text"
              value={webhookUrl}
              label="Webhook URL"
              description="Use this as the inbound message webhook URL in your provider dashboard."
              readOnly
            />
          )}

          <DialogFooter>
            {hasStoredCredentials && onDelete && (
              <Button
                type="button"
                variant="outline"
                className="text-failure hover:bg-failure/12 hover:text-failure"
                onClick={onDelete}
                disabled={isSubmitting || isDeleting}
                isLoading={isDeleting}
              >
                Remove key
              </Button>
            )}
            <Button
              type="button"
              variant="secondary"
              onClick={() => onOpenChange(false)}
              disabled={isSubmitting}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={
                usesConfigurationFields
                  ? hasMissingRequiredConfiguration || isSubmitting
                  : !apiKey || (isAwsProvider && !secretKey) || isSubmitting
              }
              isLoading={isSubmitting}
            >
              Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
