// 临时启动器：注入与桌面端一致的加解密实现后再启动 core 服务
// 目的：避免「无 codec 时密文解成空串 → 迁移回写 → 覆盖密码」的数据丢失
import { createLocalCodec } from '../packages/desktop/src/secret-codec.js';
import bundle from '../packages/core/src/index.js';

const codec = createLocalCodec();
console.log('[verify] codec injected:', JSON.stringify(bundle.setSecretCodec(codec)));

await bundle.run(process.argv.slice(2));
