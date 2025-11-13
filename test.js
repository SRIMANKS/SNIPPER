import { AutoProcessor, CLIPVisionModelWithProjection, AutoTokenizer, CLIPTextModelWithProjection, RawImage, env } from "@huggingface/transformers"

// Configure environment for GPU acceleration
env.backends.onnx.wasm.numThreads = 1;

// Function to detect available compute devices
async function detectDevice() {
    console.log('🔍 Detecting available compute devices...');
    
    // Check for WebGPU support
    if (typeof navigator !== 'undefined' && 'gpu' in navigator) {
        try {
            const adapter = await navigator.gpu.requestAdapter();
            if (adapter) {
                console.log('✅ WebGPU available! Using GPU acceleration');
                env.backends.onnx.wasm.proxy = false;
                return 'webgpu';
            }
        } catch (e) {
            console.log('⚠️ WebGPU adapter request failed:', e.message);
        }
    }
    
    console.log('ℹ️ WebGPU not available, using CPU with WebAssembly');
    return 'wasm';
}

// Main function
async function main() {
    const device = await detectDevice();
    console.log(`\n🚀 Running on: ${device.toUpperCase()}\n`);

    // Configuration for model loading
    const modelConfig = {
        device: device === 'webgpu' ? 'gpu' : 'cpu',
        progress_callback: (progress) => {
            if (progress.status === 'downloading') {
                console.log(`⬇️ Downloading: ${progress.file} - ${Math.round(progress.progress)}%`);
            } else if (progress.status === 'done') {
                console.log(`✅ Downloaded: ${progress.file}`);
            }
        }
    };

    console.log('📥 Loading CLIP models... (This may take a while on first run)');
    
    // Load processor and vision model with GPU support
    console.log('\n1️⃣ Loading vision model and processor...');
    const processor = await AutoProcessor.from_pretrained('Xenova/clip-vit-base-patch16', modelConfig);
    const vision_model = await CLIPVisionModelWithProjection.from_pretrained('Xenova/clip-vit-base-patch16', modelConfig);
    console.log('✅ Vision model loaded');

    // Load tokenizer and text model with GPU support
    console.log('\n2️⃣ Loading text model and tokenizer...');
    const tokenizer = await AutoTokenizer.from_pretrained('Xenova/clip-vit-base-patch16', modelConfig);
    const text_model = await CLIPTextModelWithProjection.from_pretrained('Xenova/clip-vit-base-patch16', modelConfig);
    console.log('✅ Text model loaded');

    // Read image and run processor
    console.log('\n3️⃣ Processing image...');
    const image = await RawImage.read('https://huggingface.co/datasets/Xenova/transformers.js-docs/resolve/main/football-match.jpg');
    const image_inputs = await processor(image);
    console.log('✅ Image processed');

    // Compute image embeddings
    console.log('\n4️⃣ Computing image embeddings...');
    const startImageTime = performance.now();
    const { image_embeds } = await vision_model(image_inputs);
    const imageTime = performance.now() - startImageTime;
    console.log(`✅ Image embeddings computed in ${imageTime.toFixed(2)}ms`);

    // Run tokenization
    console.log('\n5️⃣ Tokenizing text...');
    const texts = ['a photo of a car', 'a photo of a football match'];
    const text_inputs = tokenizer(texts, { padding: true, truncation: true });
    console.log('✅ Text tokenized');

    // Compute text embeddings
    console.log('\n6️⃣ Computing text embeddings...');
    const startTextTime = performance.now();
    const { text_embeds } = await text_model(text_inputs);
    const textTime = performance.now() - startTextTime;
    console.log(`✅ Text embeddings computed in ${textTime.toFixed(2)}ms`);

    // Display results
    console.log('\n📊 Results:');
    console.log('Image embeddings shape:', image_embeds.dims);
    console.log('Text embeddings shape:', text_embeds.dims);
    
    // Compute similarity between image and texts
    console.log('\n🔄 Computing similarity scores...');
    const imageTensor = image_embeds.data;
    const textTensor = text_embeds.data;
    
    // Models with projection output normalized embeddings
    // For normalized vectors: cosine_similarity = dot_product
    // Cosine similarity ranges from -1 (opposite) to 1 (identical)
    const embeddingSize = image_embeds.dims[image_embeds.dims.length - 1];
    const similarities = [];
    
    for (let i = 0; i < texts.length; i++) {
        let dotProduct = 0;
        
        for (let j = 0; j < embeddingSize; j++) {
            const textVal = textTensor[i * embeddingSize + j];
            dotProduct += imageTensor[j] * textVal;
        }
        
        // Cosine similarity (already normalized embeddings)
        const similarity = dotProduct;
        similarities.push(similarity);
        
        // Convert to percentage for display (0-100 scale)
        const percentage = ((similarity + 1) / 2 * 100);
        console.log(`  "${texts[i]}": ${similarity.toFixed(4)} (${percentage.toFixed(2)}%)`);
    }
    
    console.log('\n✨ Done!');
}

// Run the main function
main().catch(console.error);