import {
  awsRegionSchema,
  dynamoDbVectorConfigurationSchema,
  s3VectorsBucketNameSchema,
  s3VectorsIndexNameSchema,
} from "@ngriffin_uk/polychat-schemas";
import z from "zod/v4";

const credentialFingerprintSchema = z.string().regex(/^credential_v1_[a-f0-9]{32}$/);

export const recordedS3VectorTargetSchema = z.object({
  bucketName: s3VectorsBucketNameSchema,
  indexName: s3VectorsIndexNameSchema,
  region: awsRegionSchema,
  credentialFingerprint: credentialFingerprintSchema,
});

export const recordedDynamoDbVectorTargetSchema = dynamoDbVectorConfigurationSchema.extend({
  credentialFingerprint: credentialFingerprintSchema,
});

export type RecordedS3VectorTarget = z.infer<typeof recordedS3VectorTargetSchema>;
export type RecordedDynamoDbVectorTarget = z.infer<typeof recordedDynamoDbVectorTargetSchema>;
