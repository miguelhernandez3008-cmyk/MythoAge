import { Router } from 'express';
import { z } from 'zod';
import { requireAuth, type AuthenticatedRequest } from '../auth/auth.middleware.js';
import { BillingError, type BillingService } from './billing.service.js';
import { BILLING_STORES } from './billing.types.js';

const pinSchema = z.string().regex(/^\d{4,8}$/, 'El PIN debe tener entre 4 y 8 dígitos numéricos.');

const verifyReceiptSchema = z.object({
  store: z.enum(BILLING_STORES),
  productId: z.string().min(2).max(64),
  externalTransactionId: z.string().min(4).max(128),
  receiptPayload: z.record(z.unknown()),
  parentalPin: pinSchema.optional()
});

const configureParentalSchema = z.object({
  currentPin: pinSchema.optional(),
  newPin: pinSchema.nullable().optional(),
  monthlySpendLimitCents: z.number().int().min(0).max(1_000_000).nullable().optional()
});

const verifyPinSchema = z.object({
  pin: pinSchema
});

export function createBillingRouter(billingService: BillingService): Router {
  const router = Router();

  // Catálogo público de productos IAP multiplataforma
  router.get('/products', (_req, res) => {
    res.json(billingService.getCatalog());
  });

  // Verificación unificada de recibos (Google Play v6, Apple StoreKit 2, Steam) + acreditación a entitlements
  router.post('/verify', requireAuth, async (req: AuthenticatedRequest, res) => {
    const parsed = verifyReceiptSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'Payload de verificación IAP inválido.',
        details: parsed.error.flatten()
      });
      return;
    }

    try {
      const result = await billingService.verifyAndGrantPurchase(req.auth!.playerId, parsed.data);
      res.status(result.idempotentReplay ? 200 : 201).json(result);
    } catch (err) {
      if (err instanceof BillingError) {
        res.status(err.statusCode).json({
          code: err.code,
          error: err.message,
          ...(err.details ? { details: err.details } : {})
        });
        return;
      }
      res.status(500).json({ error: 'Error al verificar la compra IAP.' });
    }
  });

  // Historial de transacciones del jugador
  router.get('/transactions', requireAuth, async (req: AuthenticatedRequest, res) => {
    const transactions = await billingService.listTransactions(req.auth!.playerId);
    res.json({ transactions });
  });

  // Estado de control parental y gasto mensual acumulado
  router.get('/parental', requireAuth, async (req: AuthenticatedRequest, res) => {
    const status = await billingService.getParentalStatus(req.auth!.playerId);
    res.json(status);
  });

  // Configurar/actualizar/desactivar PIN parental y límite mensual de gasto
  router.put('/parental', requireAuth, async (req: AuthenticatedRequest, res) => {
    const parsed = configureParentalSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'Configuración parental inválida.',
        details: parsed.error.flatten()
      });
      return;
    }

    try {
      const status = await billingService.configureParentalControls(
        req.auth!.playerId,
        parsed.data
      );
      res.status(200).json(status);
    } catch (err) {
      if (err instanceof BillingError) {
        res.status(err.statusCode).json({
          code: err.code,
          error: err.message,
          ...(err.details ? { details: err.details } : {})
        });
        return;
      }
      res.status(500).json({ error: 'Error al actualizar el control parental.' });
    }
  });

  // Verificación pre-flight de PIN parental (para UI de tienda Unity antes de abrir checkout nativo)
  router.post('/parental/verify-pin', requireAuth, async (req: AuthenticatedRequest, res) => {
    const parsed = verifyPinSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'Formato de PIN inválido.',
        details: parsed.error.flatten()
      });
      return;
    }

    const result = await billingService.verifyParentalPin(req.auth!.playerId, parsed.data.pin);
    res.status(result.valid ? 200 : 403).json(result);
  });

  return router;
}
