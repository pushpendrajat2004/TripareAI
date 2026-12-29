import 'dotenv/config';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { NativeConnection, Worker } from '@temporalio/worker';
import * as activities from './activities';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const workflowsPath = path.join(currentDir, 'workflows.ts');

async function startWorker(): Promise<void> {
  const address = process.env.TEMPORAL_ADDRESS?.trim() || 'localhost:7233';
  const namespace = process.env.TEMPORAL_NAMESPACE?.trim() || 'default';
  const taskQueue = process.env.TEMPORAL_TASK_QUEUE?.trim() || 'hotel-rate-comparator';

  const connection = await NativeConnection.connect({ address });

  const worker = await Worker.create({
    connection,
    namespace,
    taskQueue,
    workflowsPath,
    activities,
  });

  console.log(
    `Temporal worker started (address=${address}, namespace=${namespace}, taskQueue=${taskQueue})`,
  );

  await worker.run();
}

startWorker().catch((error) => {
  console.error('Temporal worker failed to start:', error);
  process.exit(1);
});
