'use strict';

const Joi = require('joi');

const schemas = {
  initiatePayment: Joi.object({
    idempotencyKey: Joi.string().trim().max(64).required(),
    orderId:        Joi.string().hex().length(24).required(),
    paymentMethod:  Joi.string().valid('card', 'wallet', 'bank_transfer').default('card'),
  }),

  confirmPayment: Joi.object({
    // In a real processor integration this would carry provider callback
    // data. For the mock flow we accept an optional simulate flag so you
    // can deliberately test the failure path during development.
    simulateFailure: Joi.boolean().default(false),
  }),

  paymentHistory: Joi.object({
    page:   Joi.number().integer().min(1).default(1),
    limit:  Joi.number().integer().min(1).max(100).default(20),
    status: Joi.string()
      .valid('pending', 'processing', 'succeeded', 'failed', 'refunded')
      .optional(),
  }),
};

function validate(schemaName, source = 'body') {
  const schema = schemas[schemaName];
  if (!schema) throw new Error(`Unknown schema: "${schemaName}"`);

  return (req, res, next) => {
    const { error, value } = schema.validate(req[source], {
      abortEarly:   false,
      stripUnknown: true,
      convert:      true,
    });

    if (error) {
      const details = error.details.map((d) => ({
        field:   d.path.join('.'),
        message: d.message,
      }));
      return res.status(422).json({ error: 'Validation failed', details });
    }

    // req.query is a getter-only property in current Express versions —
    // mutate in place rather than reassigning, same fix applied in
    // orders-service after the express-mongo-sanitize incompatibility.
    for (const key of Object.keys(req[source])) {
      delete req[source][key];
    }
    Object.assign(req[source], value);

    return next();
  };
}

module.exports = validate;
