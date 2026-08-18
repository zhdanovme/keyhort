import SwaggerUI from "swagger-ui-dist/swagger-ui-es-bundle.js";
import "swagger-ui-dist/swagger-ui.css";
import "./style.css";

SwaggerUI({
  dom_id: "#swagger-ui",
  url: "./vault.yaml",
  deepLinking: true,
  displayRequestDuration: true,
  persistAuthorization: false,
  tryItOutEnabled: false,
  supportedSubmitMethods: [],
});
