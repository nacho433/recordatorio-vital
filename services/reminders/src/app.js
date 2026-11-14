const express = require('express');
const { errorHandler, notFoundHandler } = require('@rv/shared');
const routes = require('./routes');
const { createPublisher } = require('./events/publisher');
const { createGenerationService } = require('./services/generationService');
const { createMedicationService } = require('./services/medicationService');
const { createAppointmentService } = require('./services/appointmentService');
const { createControlService } = require('./services/controlService');
const { createInstanceService } = require('./services/instanceService');
const { createAdherenceService } = require('./services/adherenceService');

const SERVICE = 'reminders';

// Arma los servicios con sus dependencias (inyectables en los tests)
function createServices({ bus, authClient, now = () => new Date(), logger = console }) {
  const publisher = createPublisher(bus);
  const generation = createGenerationService({ authClient, now, logger });
  return {
    publisher,
    generation,
    medications: createMedicationService({ generation, now }),
    appointments: createAppointmentService({ generation, now }),
    controles: createControlService({ generation, now }),
    instances: createInstanceService({ publisher, now, logger }),
    adherence: createAdherenceService({ authClient, now }),
  };
}

function createApp(services) {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '100kb' }));
  app.locals.services = services;

  app.get('/health', (req, res) => res.json({ service: SERVICE, status: 'ok' }));
  app.use(routes);

  app.use(notFoundHandler);
  app.use(errorHandler());
  return app;
}

module.exports = { createApp, createServices, SERVICE };
