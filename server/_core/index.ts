import "dotenv/config";
import express from "express";
import { createServer } from "http";
import { createExpressMiddleware } from "@trpc/server/adapters/express";
import { registerOAuthRoutes } from "./oauth";
import { registerStorageProxy } from "./storageProxy";
import { appRouter } from "../routers";
import { createContext } from "./context";
import { createCorsMiddleware } from "./cors";
import { clearLegacySessionCookie } from "./cookies";
import { cancelVideoAnalysisJob, createVideoAnalysisJob, getVideoAnalysisJob, hasAnalysisCapacity } from "../vision/jobs";
import { MAX_VIDEO_BYTES, MAX_VIDEO_LABEL } from "../../shared/vision-config";
import type { CreateExpressContextOptions } from "@trpc/server/adapters/express";
import { analyzeMicroscopyImageWithNvidia, type SupportedImageMime } from "../vision/nvidia-morphology";

// Video analysis routes are outside tRPC, so they must check the session themselves.
async function requireApiUser(req: express.Request, res: express.Response): Promise<string | null> {
  const ctx = await createContext({ req, res } as CreateExpressContextOptions);
  if (!ctx.user) {
    res.status(401).json({ error: "يجب تسجيل الدخول أولاً لتحليل الفيديو." });
    return null;
  }
  return ctx.user.openId;
}

async function startServer() {
  const app = express();
  const server = createServer(app);

  app.use(createCorsMiddleware());
  app.use(clearLegacySessionCookie());

  // NVIDIA-backed microscopy image screening is isolated from the CASA video pipeline.
  const morphologyRequests = new Map<string, { windowStartedAt: number; count: number }>();
  app.post(
    "/api/ai/morphology",
    async (req, res, next) => {
      const ownerOpenId = await requireApiUser(req, res);
      if (!ownerOpenId) return;
      const now = Date.now();
      const usage = morphologyRequests.get(ownerOpenId);
      if (!usage || now - usage.windowStartedAt >= 60_000) {
        morphologyRequests.set(ownerOpenId, { windowStartedAt: now, count: 1 });
      } else if (usage.count >= 10) {
        res.setHeader("Retry-After", "60");
        res.status(429).json({ error: "تم الوصول إلى الحد المؤقت لتحليلات الصور. حاول بعد دقيقة." });
        return;
      } else {
        usage.count += 1;
      }
      next();
    },
    express.raw({ type: "*/*", limit: "8mb" }),
    async (req, res) => {
      if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
        res.status(400).json({ error: "لم تصل صورة صالحة إلى الخادم." });
        return;
      }
      const mimeType = (req.header("x-image-mime") || req.header("content-type") || "")
        .split(";")[0].trim().toLowerCase();
      if (!["image/jpeg", "image/png", "image/webp"].includes(mimeType)) {
        res.status(415).json({ error: "الصيغ المدعومة هي JPEG وPNG وWebP فقط." });
        return;
      }
      const imageBytes = req.body as Buffer;
      const hasValidSignature =
        (mimeType === "image/jpeg" && imageBytes.length >= 3 && imageBytes[0] === 0xff && imageBytes[1] === 0xd8 && imageBytes[2] === 0xff) ||
        (mimeType === "image/png" && imageBytes.length >= 8 && imageBytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) ||
        (mimeType === "image/webp" && imageBytes.length >= 12 && imageBytes.toString("ascii", 0, 4) === "RIFF" && imageBytes.toString("ascii", 8, 12) === "WEBP");
      if (!hasValidSignature) {
        res.status(415).json({ error: "محتوى الصورة لا يتطابق مع نوع الملف المعلن." });
        return;
      }
      const startedAt = Date.now();
      try {
        const analysis = await analyzeMicroscopyImageWithNvidia(
          req.body,
          mimeType as SupportedImageMime,
        );
        res.json({
          ok: true,
          engine: "nvidia-hosted-api",
          model: analysis.model,
          elapsedMs: Date.now() - startedAt,
          result: analysis.result,
          clinicalStatus: "research-screening-only",
        });
      } catch (error) {
        const message = error instanceof Error ? error.message : "";
        if (message.includes("not configured")) {
          res.status(503).json({ error: "خدمة تحليل الصور غير مهيأة على الخادم." });
          return;
        }
        if (message.includes("status 401") || message.includes("status 403")) {
          res.status(502).json({ error: "تعذر توثيق طلب تحليل الصور لدى مزود الخدمة." });
          return;
        }
        if (message.includes("status 429")) {
          res.setHeader("Retry-After", "30");
          res.status(503).json({ error: "خدمة تحليل الصور مشغولة حاليًا. حاول مرة أخرى لاحقًا." });
          return;
        }
        if (message.includes("status 422")) {
          res.status(422).json({ error: "تعذر على نموذج الذكاء الاصطناعي معالجة الصورة المرسلة." });
          return;
        }
        res.status(502).json({ error: "تعذر إكمال تحليل الصورة حاليًا." });
      }
    },
  );

  // Android content:// providers may send application/octet-stream or omit the video MIME.
  // This endpoint is isolated and validates the raw byte payload itself, so accept any type here.
  app.post(
    "/api/analyze-video",
    async (req, res, next) => {
      const ownerOpenId = await requireApiUser(req, res);
      if (!ownerOpenId) return;
      if (!hasAnalysisCapacity()) {
        res.setHeader("Retry-After", "30");
        res.status(429).json({ error: "وصل الخادم إلى الحد المؤقت لعمليات تحليل الفيديو. حاول مرة أخرى بعد قليل." });
        return;
      }
      (req as express.Request & { apiUserOpenId?: string }).apiUserOpenId = ownerOpenId;
      next();
    },
    express.raw({ type: "*/*", limit: MAX_VIDEO_BYTES }),
    async (req, res) => {
      const ownerOpenId = (req as express.Request & { apiUserOpenId?: string }).apiUserOpenId;
      if (!ownerOpenId) return;
    const micronsPerPixel = Number(req.header("x-microns-per-pixel"));
    const chamberDepth = Number(req.header("x-chamber-depth"));
    const contentLength = Number(req.header("content-length") || 0);
    if (contentLength > MAX_VIDEO_BYTES) {
      res.status(413).json({ error: `حجم الفيديو أكبر من ${MAX_VIDEO_LABEL}. اختر فيديو أقصر أو مضغوطًا.` });
      return;
    }
    if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
      res.status(400).json({ error: "لم يصل ملف الفيديو إلى الخادم. أعد اختيار الفيديو وتأكد من صلاحية الملفات." });
      return;
    }
    if (!Number.isFinite(micronsPerPixel) || micronsPerPixel <= 0 || !Number.isFinite(chamberDepth) || chamberDepth <= 0) {
      res.status(400).json({ error: "بيانات المعايرة غير صالحة" });
      return;
    }
    // Re-check after the body has been read to close the race between concurrent uploads.
    if (!hasAnalysisCapacity()) {
      res.setHeader("Retry-After", "30");
      res.status(429).json({ error: "وصل الخادم إلى الحد المؤقت لعمليات تحليل الفيديو. حاول مرة أخرى بعد قليل." });
      return;
    }
    const job = createVideoAnalysisJob(req.body, { micronsPerPixel, chamberDepth }, req.header("x-video-extension") || ".mp4", ownerOpenId);
    res.status(202).json({ jobId: job.id, status: job.status, progress: job.progress, stage: job.stage });
    },
  );

  app.get("/api/analyze-video/:jobId", async (req, res) => {
    const ownerOpenId = await requireApiUser(req, res);
    if (!ownerOpenId) return;
    const job = getVideoAnalysisJob(req.params.jobId);
    if (!job || job.ownerOpenId !== ownerOpenId) {
      res.status(404).json({ error: "وظيفة التحليل غير موجودة أو انتهت صلاحيتها" });
      return;
    }
    const { ownerOpenId: _ownerOpenId, ...publicJob } = job;
    res.json(publicJob);
  });

  app.post("/api/analyze-video/:jobId/cancel", async (req, res) => {
    const ownerOpenId = await requireApiUser(req, res);
    if (!ownerOpenId) return;
    const job = getVideoAnalysisJob(req.params.jobId);
    if (!job || job.ownerOpenId !== ownerOpenId) {
      res.status(404).json({ error: "وظيفة التحليل غير موجودة أو انتهت صلاحيتها" });
      return;
    }
    res.json({ cancelled: cancelVideoAnalysisJob(req.params.jobId) });
  });

  app.use((error: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    const message = error instanceof Error ? error.message : "تعذر استقبال الفيديو";
    if (/entity too large|request entity too large|limit/i.test(message)) {
      res.status(413).json({ error: `حجم الفيديو أكبر من ${MAX_VIDEO_LABEL}. اختر فيديو أقصر أو مضغوطًا.` });
      return;
    }
    res.status(400).json({ error: `تعذر استقبال الفيديو: ${message}` });
  });

  app.use(express.json({ limit: "50mb" }));
  app.use(express.urlencoded({ limit: "50mb", extended: true }));

  registerStorageProxy(app);
  registerOAuthRoutes(app);

  app.get("/api/health", (_req, res) => {
    res.json({ ok: true, timestamp: Date.now() });
  });

  app.use(
    "/api/trpc",
    createExpressMiddleware({
      router: appRouter,
      createContext,
    }),
  );

  const port = parseInt(process.env.PORT || "3000");
  server.listen(port, () => {
    console.log("[api] server listening");
  });
}

startServer().catch(() => {
  console.error("[api] server failed to start");
});
