const express = require('express');
const axios = require('axios');
const qs = require('querystring');

const app = express();
app.use(express.json());

// Telegram
const TELEGRAM_TOKEN = process.env.TELEGRAM_TOKEN;

// Salesforce
const SF_CLIENT_ID = process.env.SF_CLIENT_ID;
const SF_CLIENT_SECRET = process.env.SF_CLIENT_SECRET;
const SF_USERNAME = process.env.SF_USERNAME;
const SF_PASSWORD = process.env.SF_PASSWORD;
const SF_SECURITY_TOKEN = process.env.SF_SECURITY_TOKEN;
const SF_LOGIN_URL = process.env.SF_LOGIN_URL || 'https://login.salesforce.com';

// Объект Salesforce и поле для участников
const SF_OBJECT = 'Banya_Participants__c'; // заменить на свой API Name
const SF_FIELD_NAME = 'Name'; // поле, куда будем сохранять имя пользователя Telegram

let sfAccessToken = null;
let sfInstanceUrl = null;

// Получение токена Salesforce
async function getSalesforceToken() {
    const data = qs.stringify({
        grant_type: 'password',
        client_id: SF_CLIENT_ID,
        client_secret: SF_CLIENT_SECRET,
        username: SF_USERNAME,
        password: SF_PASSWORD + SF_SECURITY_TOKEN
    });

    try {
        const res = await axios.post(`${SF_LOGIN_URL}/services/oauth2/token`, data, {
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' }
        });
        sfAccessToken = res.data.access_token;
        sfInstanceUrl = res.data.instance_url;
        console.log('Salesforce token obtained');
    } catch (err) {
        console.error('Error getting Salesforce token:', err.response?.data || err.message);
    }
}

// Проверка работы сервера
app.get('/', (req, res) => {
    res.send('Banya Bot is running');
});

// Telegram webhook
app.post('/telegram/webhook', async (req, res) => {
    const message = req.body.message;
    if (!message) return res.sendStatus(200);

    const chatId = message.chat.id;
    const text = message.text;
    const userName = message.from.first_name || 'Unknown';

    console.log('Received message:', text, 'from', userName);

    if (text === '+') {
        try {
            if (!sfAccessToken) {
                console.log('Getting Salesforce token...');
                await getSalesforceToken();
            }

            if (!sfAccessToken) {
                console.error('Salesforce token not obtained, cannot continue');
                return res.sendStatus(500);
            }

            // Добавляем участника в Salesforce
            try {
                await axios.post(
                    `${sfInstanceUrl}/services/data/v57.0/sobjects/${SF_OBJECT}/`,
                    { [SF_FIELD_NAME]: userName },
                    { headers: { Authorization: `Bearer ${sfAccessToken}` } }
                );
                console.log(`Added participant "${userName}" to Salesforce`);
            } catch (err) {
                console.error('Error adding participant to Salesforce:', err.response?.data || err.message);
            }

            // Получаем всех участников для списка
            let names = [];
            try {
                const participantsRes = await axios.get(
                    `${sfInstanceUrl}/services/data/v57.0/query/`,
                    {
                        headers: { Authorization: `Bearer ${sfAccessToken}` },
                        params: { q: `SELECT ${SF_FIELD_NAME} FROM ${SF_OBJECT}` }
                    }
                );
                names = participantsRes.data.records.map(r => r[SF_FIELD_NAME]);
                console.log('Current participants:', names);
            } catch (err) {
                console.error('Error querying Salesforce participants:', err.response?.data || err.message);
            }

            const numberedList = names.map((n, i) => `${i + 1}. ${n}`).join('\n');

            // Отправляем пользователю
            await axios.post(`https://api.telegram.org/bot${TELEGRAM_TOKEN}/sendMessage`, {
                chat_id: chatId,
                text: `✅ Ты добавлен! Участники:\n${numberedList}`
            });

        } catch (err) {
            console.error('Error processing +:', err.response?.data || err.message);
        }
    }

    res.sendStatus(200);
});

const PORT = process.env.PORT || 3000;
// Тест получения токена Salesforce
app.get('/sf-test', async (req, res) => {
    try {
        if (!sfAccessToken) await getSalesforceToken();
        res.send({ accessToken: sfAccessToken, instanceUrl: sfInstanceUrl });
    } catch (err) {
        res.send({ error: err.response?.data || err.message });
    }
});
app.listen(PORT, () => console.log(`Server running on port ${PORT}`));