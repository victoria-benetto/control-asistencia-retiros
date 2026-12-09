import swaggerJsdoc from 'swagger-jsdoc';

let spec = {};
try {
  const options: swaggerJsdoc.Options = {
    definition: {
      openapi: '3.0.0',
      info: {
        title: 'VULPIARE API - Asistencia & Control de Retiros',
        version: '1.0.0',
        description: 'Documentación de la API Backend de VULPIARE para la gestión de asistencia, control de retiros de alumnas, ABM y login por DNI.',
      },
      servers: [
        {
          url: 'http://localhost:3001',
          description: 'Servidor de Desarrollo Local',
        },
      ],
      components: {
        securitySchemes: {
          BearerAuth: {
            type: 'http',
            scheme: 'bearer',
            bearerFormat: 'JWT',
            description: 'Token JWT firmado emitido por POST /api/auth/login',
          },
        },
      },
    },
    apis: ['./src/routes/*.ts', './src/index.ts', './routes/*.js'],
  };
  spec = swaggerJsdoc(options);
} catch (e) {
  console.warn('⚠️ Swagger spec generation skipped in serverless environment:', e);
}

export const swaggerSpec = spec;
