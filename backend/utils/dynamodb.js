import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient, GetCommand, ScanCommand } from "@aws-sdk/lib-dynamodb";

const client = new DynamoDBClient({
  region: process.env.AWS_REGION,
});

const docClient = DynamoDBDocumentClient.from(client);

export { docClient };

export async function getUserByUsername(username) {
  try {
    const result = await docClient.send(
      new GetCommand({
        TableName: process.env.DYNAMODB_TABLE_NAME,
        Key: { username },
      })
    );

    return result.Item || null;
  } catch (err) {
    console.error("❌ DynamoDB getUserByUsername error:", err);
    throw err;
  }
}


// Perfil de Beezy cuyo usuario de Cognito es otro (p. ej. ale ↔ alejandra).
// La tabla tiene ~20 filas, el scan es barato y solo se usa cuando no hay coincidencia directa.
export async function getUserByCognitoUsername(cognitoUsername) {
  const result = await docClient.send(
    new ScanCommand({
      TableName: process.env.DYNAMODB_TABLE_NAME,
      FilterExpression: "cognitoUsername = :u",
      ExpressionAttributeValues: { ":u": cognitoUsername },
    })
  );
  return result.Items?.[0] || null;
}
