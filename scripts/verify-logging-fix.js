
import { indexerLog, ProgressBar, setLogLevel } from '../src/utils/logger.js';
import { logManager } from '../src/core/log-manager.js';

// Setup environment
Object.defineProperty(process.stderr, 'isTTY', { value: true });
logManager.isTTY = true; 
setLogLevel('DEBUG');

// Test 1: Error Serialization
console.log("\n=== Test 1: Error Serialization (Standard Text) ===");
const testError = new Error("Something went wrong");
testError.cause = new Error("Root cause failure");
indexerLog.error("Testing Error Object", testError);

// Test 2: JSON Format
console.log("\n=== Test 2: JSON Format Switch ===");
logManager.setFormat('json');
indexerLog.info("This should be JSON", { foo: "bar", complicated: { value: 123 } });
indexerLog.error("This is a JSON Error", testError);

// Test 3: Revert to Text & Progress Bar
console.log("\n=== Test 3: Revert to Text + Progress Bar ===");
logManager.setFormat('text');

const bar = new ProgressBar('TestBar', { barWidth: 20 });
bar.start({ totalFiles: 10, filesProcessed: 0, totalChunks: 0, chunksProcessed: 0 });

(async () => {
    for (let i = 0; i <= 10; i++) {
        await new Promise(r => setTimeout(r, 50)); 
        bar.tick(`file_${i}.js`, 1);
        if (i === 5) {
            indexerLog.info("Interleaved Log", { step: i });
        }
    }
    bar.complete("Done");
    console.log("\n=== Verification Finished ===");
})();
