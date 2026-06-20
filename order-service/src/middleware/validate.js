'use strict';

const Joi = require('joi');

const schemas = {
  createOrder: Joi.object({
    idempotencyKey: Joi.string().trim().max(64).required(),
    items: Joi.array()
      .items(
        Joi.object({
          productId: Joi.string().hex().length(24).required(),
          quantity:  Joi.number().integer().min(1).max(1000).required(),
        })
      )
      .min(1)
      .max(50)
      .required(),
    currency: Joi.string().length(3).uppercase().default('USD'),
  }),

  listOrders: Joi.object({
    page:   Joi.number().integer().min(1).default(1),
    limit:  Joi.number().integer().min(1).max(100).default(20),
    status: Joi.string()
      .valid('pending', 'confirmed', 'cancelled')
      .optional(),
  }),

  cancelOrder: Joi.object({
    reason: Joi.string().trim().max(500).required(),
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
    // reassigning it directly (req.query = value) throws a TypeError.
    // req.body and req.params are normal writable properties and would
    // be fine to reassign, but we mutate all three the same way here for
    // consistency and to avoid this breaking again if Express locks down
    // req.body/req.params in a future version too.
    for (const key of Object.keys(req[source])) {
      delete req[source][key];
    }
    Object.assign(req[source], value);

    return next();
  };
}

module.exports = validate;