import dotenv from "dotenv";
import { GoogleGenAI } from "@google/genai";

dotenv.config();

async function showGeminiModels() {
    try {
        const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
        console.log("Отримання списку моделей...\n");
        
        const response = await ai.models.list();
        const allModels = [];

        // Перевіряємо, чи response є ітератором, чи масивом
        if (typeof response[Symbol.asyncIterator] === 'function') {
            for await (const model of response) {
                allModels.push(model);
            }
        } else if (Array.isArray(response)) {
            allModels.push(...response);
        } else if (response.models && Array.isArray(response.models)) {
            allModels.push(...response.models);
        }

        if (allModels.length === 0) {
            console.log("❌ Моделей не знайдено. Перевірте API ключ.");
            return;
        }

        console.log("=== АКТУАЛЬНІ МОДЕЛІ GEMINI ДЛЯ ТЕКСТУ ===\n");

        // Спрощуємо фільтр, щоб побачити всі доступні моделі
        const filteredModels = allModels.filter(model => 
            !model.name.includes('embedding') && 
            !model.name.includes('rank')
        );

        filteredModels.forEach(model => {
            const shortName = model.name.replace('models/', '');
            // Виводимо методи для діагностики
            const methods = model.supportedGenerationMethods || [];
            
            console.log(`🔹 ID: ${shortName}`);
            console.log(`   Назва: ${model.displayName || 'Без назви'}`);
            if (model.inputTokenLimit) {
                console.log(`   Контекст: ${(model.inputTokenLimit / 1000).toFixed(0)}k токенів`);
            }
            console.log(`   Методи: ${methods.join(', ')}`);
            console.log('-----------------------------------');
        });

    } catch (error) {
        console.error("Помилка:", error.message);
    }
}

showGeminiModels();
