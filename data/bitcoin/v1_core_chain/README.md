# v1 -- Core Chain Data Structure

区块链最核心的数据结构：一个通过哈希指针串联的不可变区块列表。

## 技术栈
- Python 3, hashlib (SHA-256), json, time

## 运行
```bash
py main.py
```

## 知识点
- **区块结构**: index, timestamp, data, previous_hash, hash
- **SHA-256 哈希**: 对区块内容的确定性摘要，任意输入产生固定 256-bit 输出
- **创世块**: 链的第一个块，previous_hash 硬编码为 "0"
- **哈希链**: 每个区块包含前一区块的哈希，形成密码学链接
- **链验证**: 校验两个维度 -- 单个区块的数据完整性（hash == recompute_hash()）和区块间的链接完整性（previous_hash == 前一区块的 hash）
- **防篡改**: 修改任一区块的数据会使它的 hash 失效；即使重新计算该区块的 hash，也会破坏下一区块的 previous_hash 链接
