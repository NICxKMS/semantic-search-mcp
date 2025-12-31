# Optimization Dependency Graph

This document contains Mermaid diagrams showing optimization dependencies.

## Full Dependency Graph

```mermaid
%%{init: {'theme': 'base', 'themeVariables': { 'primaryColor': '#4CAF50', 'primaryTextColor': '#fff', 'primaryBorderColor': '#388E3C', 'lineColor': '#666', 'secondaryColor': '#2196F3', 'tertiaryColor': '#FFC107'}}}%%

flowchart TB
    subgraph P1["🚀 PHASE 1: Quick Wins (1-2 days)"]
        direction TB
        O48["#48 fp16 default<br/>⏱️ 5 min | 📈 30-50%"]
        O44["#44 session_options<br/>⏱️ 10 min | 📈 5-10%"]
        O45["#45 warmup texts<br/>⏱️ 30 min | 📈 20%"]
        O112["#112 multi-size warmup<br/>⏱️ 15 min | 📈 5%"]
        O114["#114 concurrency=3<br/>⏱️ 5 min | 📈 10%"]
        O115["#115 batch align<br/>⏱️ 5 min | 📈 5%"]
        O5["#5 freeze config<br/>⏱️ 5 min | 📈 V8"]
        O7["#7 compile patterns<br/>⏱️ 30 min | 📈 5%"]
        O36["#36 shutdown handlers<br/>⏱️ 10 min | 📈 reliability"]
    end

    subgraph P2["🏗️ PHASE 2: Foundation (3-5 days)"]
        direction TB
        O110["#110 global batch<br/>⏱️ 4h | 📈 2-4×"]
        O116["#116 batch accum<br/>⏱️ 2h | 📈 included"]
        O130["#130 batch coord<br/>⏱️ 2h | 📈 included"]
        O86["#86 HNSW index<br/>⏱️ 4h | 📈 10×"]
        O87["#87 HNSW+rerank<br/>⏱️ 2h | 📈 included"]
        O88["#88 auto-select<br/>⏱️ 1h | 📈 included"]
        O95["#95-98 lru-cache<br/>⏱️ 2h | 📈 memory"]
        O50["#50,52,54 V8 opts<br/>⏱️ 4h | 📈 10%"]
    end

    subgraph P3["⚙️ PHASE 3: Medium (1-2 weeks)"]
        direction TB
        O83["#83 bge model<br/>⏱️ 1h | 📈 +10% quality"]
        O91["#91-94 WASM SIMD<br/>⏱️ 8h | 📈 2-4× vectors"]
        O57["#57 contig vectors<br/>⏱️ 4h | 📈 memory"]
        O99["#99-100 append log<br/>⏱️ 8h | 📈 faster save"]
        O124["#124-125 stream persist<br/>⏱️ 4h | 📈 included"]
        O119["#119 pre-opt model<br/>⏱️ 4h | 📈 cold start"]
    end

    subgraph P4["🔬 PHASE 4: Advanced (2-3 weeks)"]
        direction TB
        O102["#102 nomic model<br/>⏱️ 2h | 📈 Matryoshka"]
        O103["#103 multi-dim<br/>⏱️ 4h | 📈 included"]
        O104["#104 2-stage search<br/>⏱️ 4h | 📈 100× search"]
        O106["#106 layer norm<br/>⏱️ 2h | 📈 quality"]
        O107["#107 binary quant<br/>⏱️ 4h | 📈 memory"]
        O127["#127 GPU isolate<br/>⏱️ 8h | 📈 thread safety"]
        O128["#128 pipeline arch<br/>⏱️ 8h | 📈 10× pipe"]
        O129["#129 SharedBuffer<br/>⏱️ 4h | 📈 zero-copy"]
    end

    subgraph P5["🔮 PHASE 5: Research"]
        direction TB
        O13["#13 BPE cache<br/>🔄 Research"]
        O18["#18 mmap files<br/>🔄 Research"]
        O26["#26,101 WAL<br/>🔄 Research"]
        O29["#29 HyDE query<br/>🔄 Research"]
        O31["#31 SQLite vectors<br/>🔄 Research"]
    end

    subgraph BLOCKED["❌ BLOCKED"]
        direction TB
        O47["#47,78,79,113<br/>I/O Binding"]
        O49["#49 Device tensors"]
        O80["#80 GPU mem pool"]
        O118["#118 ONNX wrapper"]
    end

    %% Phase 1 to Phase 2
    O48 --> O110
    O44 --> O110
    O45 --> O112

    %% Phase 2 internal
    O110 --> O116
    O116 --> O130
    O86 --> O87
    O87 --> O88

    %% Phase 2 to Phase 3
    O110 --> O83
    O91 --> O57
    O99 --> O124

    %% Phase 3 to Phase 4
    O83 -.-> O102
    O102 --> O103
    O103 --> O104
    O103 --> O106
    O106 --> O107
    O127 --> O128
    O128 --> O129

    %% Styling
    classDef phase1 fill:#4CAF50,stroke:#388E3C,color:#fff
    classDef phase2 fill:#2196F3,stroke:#1976D2,color:#fff
    classDef phase3 fill:#FF9800,stroke:#F57C00,color:#fff
    classDef phase4 fill:#9C27B0,stroke:#7B1FA2,color:#fff
    classDef phase5 fill:#607D8B,stroke:#455A64,color:#fff
    classDef blocked fill:#F44336,stroke:#D32F2F,color:#fff

    class O48,O44,O45,O112,O114,O115,O5,O7,O36 phase1
    class O110,O116,O130,O86,O87,O88,O95,O50 phase2
    class O83,O91,O57,O99,O124,O119 phase3
    class O102,O103,O104,O106,O107,O127,O128,O129 phase4
    class O13,O18,O26,O29,O31 phase5
    class O47,O49,O80,O118 blocked
```

## Critical Path (Maximum Impact)

```mermaid
%%{init: {'theme': 'base', 'themeVariables': { 'primaryColor': '#FF5722'}}}%%

flowchart LR
    subgraph CRITICAL["🎯 CRITICAL PATH"]
        direction LR
        C1["#48<br/>fp16"]
        C2["#44<br/>session opts"]
        C3["#110<br/>global batch"]
        C4["#86<br/>HNSW"]
        C5["#104<br/>2-stage"]
        
        C1 -->|"30-50%<br/>faster GPU"| C2
        C2 -->|"10%<br/>additional"| C3
        C3 -->|"2-4×<br/>throughput"| C4
        C4 -->|"10×<br/>search"| C5
    end

    C5 -->|"TOTAL"| RESULT["📈 100×<br/>improvement"]

    style C1 fill:#4CAF50,stroke:#388E3C,color:#fff
    style C2 fill:#4CAF50,stroke:#388E3C,color:#fff
    style C3 fill:#2196F3,stroke:#1976D2,color:#fff
    style C4 fill:#2196F3,stroke:#1976D2,color:#fff
    style C5 fill:#9C27B0,stroke:#7B1FA2,color:#fff
    style RESULT fill:#FF5722,stroke:#E64A19,color:#fff
```

## Parallelizable Groups

```mermaid
%%{init: {'theme': 'base'}}%%

flowchart TB
    subgraph PARALLEL["⚡ CAN BE DONE IN PARALLEL"]
        direction TB
        
        subgraph GA["Group A: GPU Optimizations"]
            direction LR
            GA1["#48 fp16"]
            GA2["#44 session"]
            GA3["#45 warmup"]
            GA4["#112 sizes"]
            GA5["#114 concur"]
            GA6["#115 align"]
        end
        
        subgraph GB["Group B: V8 Optimizations"]
            direction LR
            GB1["#5 freeze"]
            GB2["#50 shapes"]
            GB3["#52 init"]
            GB4["#54 try-catch"]
        end
        
        subgraph GC["Group C: Search (Independent)"]
            direction LR
            GC1["#86 HNSW"]
            GC2["#87 rerank"]
            GC3["#88 auto"]
            GC4["#91-94 SIMD"]
        end
        
        subgraph GD["Group D: Cache (Independent)"]
            direction LR
            GD1["#95-98 LRU"]
            GD2["#99-100 log"]
        end
    end

    GA -.->|"Same PR"| MERGE["🔀 Merge All"]
    GB -.->|"Same PR"| MERGE
    GC -.->|"Separate track"| MERGE
    GD -.->|"Separate track"| MERGE

    style GA fill:#4CAF50,stroke:#388E3C
    style GB fill:#2196F3,stroke:#1976D2
    style GC fill:#FF9800,stroke:#F57C00
    style GD fill:#9C27B0,stroke:#7B1FA2
```

## Phase 1 Detail

```mermaid
%%{init: {'theme': 'base', 'themeVariables': { 'primaryColor': '#4CAF50'}}}%%

flowchart TB
    subgraph P1["PHASE 1: Quick Wins"]
        direction TB
        
        subgraph GPU["GPU Pipeline"]
            O48["#48 fp16 default<br/>━━━━━━━━━━━━━━━<br/>📁 gpu-processor.js:19<br/>⏱️ 5 minutes<br/>📈 30-50% faster"]
            O44["#44 session_options<br/>━━━━━━━━━━━━━━━<br/>📁 gpu-processor.js<br/>⏱️ 10 minutes<br/>📈 5-10% faster"]
            O45["#45 warmup texts<br/>━━━━━━━━━━━━━━━<br/>📁 gpu-processor.js<br/>⏱️ 30 minutes<br/>📈 20% first batch"]
            O112["#112 multi-size<br/>━━━━━━━━━━━━━━━<br/>📁 gpu-processor.js<br/>⏱️ 15 minutes<br/>📈 JIT coverage"]
            O114["#114 concurrency<br/>━━━━━━━━━━━━━━━<br/>📁 gpu-processor.js<br/>⏱️ 5 minutes<br/>📈 10% throughput"]
            O115["#115 batch align<br/>━━━━━━━━━━━━━━━<br/>📁 gpu-processor.js<br/>⏱️ 5 minutes<br/>📈 GPU efficiency"]
        end
        
        subgraph OTHER["Other Quick Wins"]
            O5["#5 freeze config<br/>━━━━━━━━━━━━━━━<br/>📁 config.js<br/>⏱️ 5 minutes<br/>📈 V8 optimization"]
            O7["#7 compile patterns<br/>━━━━━━━━━━━━━━━<br/>📁 ignore-patterns.js<br/>⏱️ 30 minutes<br/>📈 5% discovery"]
            O36["#36 shutdown<br/>━━━━━━━━━━━━━━━<br/>📁 index.js<br/>⏱️ 10 minutes<br/>📈 reliability"]
        end
    end
    
    O48 --> O44
    O44 --> O45
    O45 --> O112
    
    TOTAL["📊 TOTAL PHASE 1<br/>━━━━━━━━━━━━━━━<br/>⏱️ ~2 hours<br/>📈 30-80% improvement"]
    
    GPU --> TOTAL
    OTHER --> TOTAL

    style O48 fill:#4CAF50,stroke:#388E3C,color:#fff
    style O44 fill:#4CAF50,stroke:#388E3C,color:#fff
    style O45 fill:#4CAF50,stroke:#388E3C,color:#fff
    style O112 fill:#4CAF50,stroke:#388E3C,color:#fff
    style O114 fill:#4CAF50,stroke:#388E3C,color:#fff
    style O115 fill:#4CAF50,stroke:#388E3C,color:#fff
    style TOTAL fill:#FF5722,stroke:#E64A19,color:#fff
```

## Implementation Order Recommendation

```mermaid
%%{init: {'theme': 'base'}}%%

gantt
    title Optimization Implementation Timeline
    dateFormat  YYYY-MM-DD
    
    section Phase 1
    #48 fp16 default           :p1a, 2025-01-01, 1h
    #44 session_options        :p1b, after p1a, 1h
    #45 warmup texts           :p1c, after p1b, 2h
    #112 multi-size warmup     :p1d, after p1c, 1h
    #114 concurrency           :p1e, after p1d, 1h
    #115 batch align           :p1f, after p1e, 1h
    #5 freeze config           :p1g, 2025-01-01, 1h
    #7 compile patterns        :p1h, after p1g, 2h
    #36 shutdown handlers      :p1i, after p1h, 1h
    
    section Phase 2
    #110 global batch          :p2a, 2025-01-03, 4h
    #86 HNSW index             :p2b, 2025-01-03, 4h
    #87 HNSW+rerank            :p2c, after p2b, 2h
    #88 auto-select            :p2d, after p2c, 1h
    #95-98 lru-cache           :p2e, 2025-01-03, 2h
    #50,52,54 V8 opts          :p2f, after p2e, 4h
    
    section Phase 3
    #83 bge model              :p3a, 2025-01-10, 1h
    #91-94 WASM SIMD           :p3b, after p3a, 8h
    #99-100 append log         :p3c, 2025-01-10, 8h
    #119 pre-opt model         :p3d, after p3c, 4h
    
    section Phase 4
    #102-107 Matryoshka        :p4a, 2025-01-24, 16h
    #127-130 Worker+GPU        :p4b, after p4a, 24h
```

---

## How to View These Diagrams

### Option 1: GitHub/GitLab
These Mermaid diagrams render automatically on GitHub and GitLab.

### Option 2: VS Code
Install the "Markdown Preview Mermaid Support" extension:
```
ext install bierner.markdown-mermaid
```

### Option 3: Online
Copy the Mermaid code to https://mermaid.live/

### Option 4: Generate Images
```bash
npm install -g @mermaid-js/mermaid-cli
mmdc -i DEPENDENCY-GRAPH.md -o dependency-graph.png
```

---

*Generated by Ouroboros AI Assistant*
