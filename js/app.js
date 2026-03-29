class JarvisSystem {
    constructor() {
        // Inicializar cliente de Supabase
        this.supabase = window.supabase.createClient(
            'https://xzchfmwilvwmcahdbeyy.supabase.co/',
            'sb_publishable_XNQvgLhGjsJE6_r5FAkqhw_rflWvFfo'
        );
        this.session = null;
        this.state = {
            goals: [],
            calendar: {},
            completion: {},
            lastLogin: new Date().toDateString()
        };
        this.currentModalMode = null; 
        this.selectedCalCell = null; 
        this.selectedGoalId = null; // Guardar id de la meta inspeccionada
        
        this.init();
    }

    async init() {
        this.cacheDOM();
        this.bindEvents();

        // Chequeo de Sesión de Supabase
        const { data: { session } } = await this.supabase.auth.getSession();
        if (!session) {
            document.getElementById('loginOverlay').style.display = 'flex';
            if (window.lucide) window.lucide.createIcons();
            return; // Bloqueamos la inicialización del dashboard hasta loguearse
        }
        
        this.session = session;
        document.getElementById('loginOverlay').style.display = 'none';

        await this.loadData();
        this.startClock();
        this.renderAll();
    }

    async login() {
        const email = document.getElementById('loginEmail').value;
        const pass = document.getElementById('loginPassword').value;
        const btn = document.getElementById('loginBtn');
        const err = document.getElementById('loginError');
        
        btn.innerHTML = '<i data-lucide="loader" style="width:14px;height:14px;"></i> Verificando...';
        err.style.display = 'none';
        if (window.lucide) window.lucide.createIcons();
        
        const { data, error } = await this.supabase.auth.signInWithPassword({
            email: email,
            password: pass
        });
        
        if (error) {
            err.innerText = '⚠ ' + error.message;
            err.style.display = 'block';
            btn.innerHTML = '<i data-lucide="log-in" style="width:14px;height:14px;"></i> Ingresar';
            if (window.lucide) window.lucide.createIcons();
        } else {
            this.session = data.session;
            document.getElementById('loginOverlay').style.display = 'none';
            await this.loadData();
            this.startClock();
            this.renderAll();
        }
    }

    async logout() {
        await this.supabase.auth.signOut();
        window.location.reload();
    }

    async loadData() {
        try {
            // 1. Cargar Metas e Hitos
            const { data: goalsData } = await this.supabase.from('goals').select('*, milestones(*)').order('created_at', { ascending: false });
            this.state.goals = goalsData || [];
            
            // 2. Cargar Calendario
            const { data: calData } = await this.supabase.from('calendar_events').select('*');
            this.state.calendar = {};
            if (calData) {
                calData.forEach(event => {
                    if (event.category) {   
                        this.state.calendar[event.category] = { title: event.title, event_id: event.id };
                    }
                });
            }
            
            // 3. Cargar historial de completados
            const { data: logsData } = await this.supabase.from('activity_logs').select('*');
            this.state.completion = {};
            if (logsData) {
                logsData.forEach(log => {
                    if (log.notes) this.state.completion[log.notes] = true;
                });
            }
            
            this.state.lastLogin = new Date().toDateString();
            
        } catch (err) {
            console.error("Error cargando datos desde Supabase:", err);
        }
    }

    cacheDOM() {
        this.timeEl = document.getElementById('currentTime');
        this.dateEl = document.getElementById('currentDate');
        this.habitsContainer = document.getElementById('habitsContainer');
        this.goalsContainer = document.getElementById('goalsContainer');
        this.calendarContainer = document.getElementById('calendarContainer');
        this.reportContainer = document.getElementById('reportContainer');
        this.monthlyTotalRatio = document.getElementById('monthlyTotalRatio');
        // Legacy progress bar (kept for compat, ring is the new primary indicator)
        this.progressBar = document.getElementById('dailyProgressBar');
        this.progressText = document.getElementById('dailyProgressText');
        // New ring elements
        this.ringProgress = document.getElementById('ringProgress');
        this.ringCenterText = document.getElementById('ringCenterText');
        this.ringStatValue = document.getElementById('ringStatValue');
        this.ringStatSub = document.getElementById('ringStatSub');
        this.todayDayBadge = document.getElementById('todayDayBadge');
        this.tomorrowContainer = document.getElementById('tomorrowContainer');
        this.todayColLabel = document.getElementById('todayColLabel');
        this.tomorrowColLabel = document.getElementById('tomorrowColLabel');
        
        this.modalOverlay = document.getElementById('modalOverlay');
        this.modalTitle = document.getElementById('modalTitle');
        this.modalInputName = document.getElementById('modalInputName');
        this.modalSubmitBtn = document.getElementById('modalSubmitBtn');
        this.modalDeleteBtn = document.getElementById('modalDeleteBtn');
    }

    bindEvents() {
        this.modalSubmitBtn.addEventListener('click', () => this.handleModalSubmit());
        
        this.modalDeleteBtn.addEventListener('click', async () => {
            if (this.currentModalMode === 'calendar') {
                const cellId = this.selectedCalCell;
                const existingId = this.state.calendar[cellId]?.event_id;
                if (existingId) {
                    await this.supabase.from('calendar_events').delete().eq('id', existingId);
                }
                delete this.state.calendar[cellId];
                this.renderAll();
                this.closeModal();
            }
        });

        // Close on overlay click for both modals
        this.modalOverlay.addEventListener('click', (e) => {
            if (e.target === this.modalOverlay) this.closeModal();
        });
        
        const goalModalOverlay = document.getElementById('goalDetailsModalOverlay');
        if(goalModalOverlay) {
            goalModalOverlay.addEventListener('click', (e) => {
                if(e.target === goalModalOverlay) this.closeGoalDetailsModal();
            });
        }

        const morningModalOverlay = document.getElementById('morningTextModalOverlay');
        if(morningModalOverlay) {
            morningModalOverlay.addEventListener('click', (e) => {
                if(e.target === morningModalOverlay) this.closeMorningTextModal();
            });
        }
    }

    startClock() {
        const updateTime = () => {
            const now = new Date();
            this.timeEl.innerText = now.toLocaleTimeString('es-ES', { hour12: false });
            const dateStr = now.toLocaleDateString('es-ES', { day: '2-digit', month: 'short', year: 'numeric' });
            this.dateEl.innerText = dateStr.toUpperCase();
        };
        
        const checkDay = () => {
             const now = new Date();
             if (this.state.lastLogin !== now.toDateString()) {
                 this.state.lastLogin = now.toDateString();
                 this.saveState();
                 this.renderAll();
             }
        };

        updateTime();
        setInterval(() => {
            updateTime();
            checkDay();
            if (this.updateTimeIndicator) this.updateTimeIndicator();
        }, 1000);
    }

    async saveState() {
        // Guardado local de respaldo veloz
        localStorage.setItem('jarvis_goals', JSON.stringify(this.state.goals));
        localStorage.setItem('jarvis_calendar', JSON.stringify(this.state.calendar));
        localStorage.setItem('jarvis_completion', JSON.stringify(this.state.completion));
        localStorage.setItem('jarvis_lastLogin', this.state.lastLogin);
    }

    renderAll() {
        this.renderHabits();
        this.renderGoals();
        this.renderCalendar();
        this.renderMonthlyReport();
        if (window.lucide) {
            window.lucide.createIcons();
        }
    }

    // --- Hábitos Diarios Dinámicos desde Calendario ---
    renderHabits() {
        if(!this.habitsContainer) return;
        this.habitsContainer.innerHTML = '';
        if(this.tomorrowContainer) this.tomorrowContainer.innerHTML = '';
        
        const daysIndex = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
        const hours = [6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 1, 2, 3, 4, 5];
        const now = new Date();

        // ---- TODAY ----
        const todayName = daysIndex[now.getDay()];
        if (this.todayDayBadge) this.todayDayBadge.innerText = todayName.toUpperCase();
        if (this.todayColLabel) this.todayColLabel.innerText = todayName;

        const year = now.getFullYear();
        const month = String(now.getMonth() + 1).padStart(2, '0');
        const day = String(now.getDate()).padStart(2, '0');
        const todayDateStr = `${year}-${month}-${day}`;

        const todaysActivities = [];
        hours.forEach(hour => {
            const cellId = `${todayName}_${hour}`;
            const activityObj = this.state.calendar[cellId];
            if (activityObj) {
                const activityTitle = typeof activityObj === 'object' ? activityObj.title : activityObj;
                todaysActivities.push({
                    id: cellId,
                    time: hour,
                    name: activityTitle,
                    completed: !!this.state.completion[`${todayDateStr}_${cellId}`]
                });
            }
        });

        const total = todaysActivities.length;
        let completedCount = 0;
        todaysActivities.forEach(act => { if (act.completed) completedCount++; });
        const pct = total === 0 ? 0 : Math.round((completedCount / total) * 100);
        this._updateRing(pct, completedCount, total);

        if (total === 0) {
            this.habitsContainer.innerHTML = '<div class="log-entry system">Sin hábitos para hoy. Agregá actividades en el Calendario 📅</div>';
        } else {
            todaysActivities.forEach((act, i) => {
                const card = document.createElement('div');
                card.className = `item-card animate-in ${act.completed ? 'completed-card' : ''}`;
                card.style.animationDelay = `${i * 35}ms`;
                card.innerHTML = `
                    <div class="habit-header">
                        <div class="habit-check ${act.completed ? 'done' : ''}" onclick="app.toggleDailyActivity('${act.id}')">
                            <i data-lucide="check" class="check-icon"></i>
                        </div>
                        <div class="habit-details">
                            <span class="habit-name ${act.completed ? 'done-text' : ''}">${act.name}</span>
                        </div>
                        <div style="display:flex; align-items:center; gap:0.4rem; flex-shrink:0;">
                            ${act.name.toLowerCase().includes('despertar') ? `<button class="jarvis-btn outline" style="padding:0.1rem 0.5rem;font-size:0.65rem;width:auto;border-radius:5px;" onclick="app.showMorningTextModal(event)">Leer</button>` : ''}
                            <span class="habit-time-badge">${act.time}:00</span>
                        </div>
                    </div>
                `;
                this.habitsContainer.appendChild(card);
            });
        }

        // ---- TOMORROW ----
        if (!this.tomorrowContainer) return;
        const tomorrowDate = new Date(now);
        tomorrowDate.setDate(tomorrowDate.getDate() + 1);
        const tomorrowName = daysIndex[tomorrowDate.getDay()];
        if (this.tomorrowColLabel) this.tomorrowColLabel.innerText = tomorrowName;

        const tomorrowActivities = [];
        hours.forEach(hour => {
            const cellId = `${tomorrowName}_${hour}`;
            const activityObj = this.state.calendar[cellId];
            if (activityObj) {
                const activityTitle = typeof activityObj === 'object' ? activityObj.title : activityObj;
                tomorrowActivities.push({ time: hour, name: activityTitle });
            }
        });

        if (tomorrowActivities.length === 0) {
            this.tomorrowContainer.innerHTML = '<div class="log-entry system">Sin actividades programadas 🌙</div>';
        } else {
            tomorrowActivities.forEach((act, i) => {
                const card = document.createElement('div');
                card.className = 'item-card animate-in';
                card.style.animationDelay = `${i * 35}ms`;
                card.innerHTML = `
                    <div class="habit-header">
                        <div style="width:22px;height:22px;border:2px solid rgba(168,85,247,0.25);border-radius:6px;flex-shrink:0;"></div>
                        <div class="habit-details">
                            <span class="habit-name" style="color:var(--text-secondary);">${act.name}</span>
                        </div>
                        <span class="tomorrow-time-badge">${act.time}:00</span>
                    </div>
                `;
                this.tomorrowContainer.appendChild(card);
            });
        }
    }

    _updateRing(pct, completed, total) {
        if (!this.ringProgress) return;
        const circumference = 2 * Math.PI * 22; // r=22
        const offset = circumference - (pct / 100) * circumference;
        this.ringProgress.style.strokeDashoffset = offset;

        if (this.ringCenterText) this.ringCenterText.innerText = `${pct}%`;
        if (this.ringStatValue) this.ringStatValue.innerText = `${completed} / ${total}`;
        
        if (this.ringStatSub) {
            if (total === 0) {
                this.ringStatSub.innerText = 'Agregá hábitos al calendario 📅';
            } else if (pct === 100) {
                this.ringStatSub.innerText = '¡Día perfecto! 🎉';
                // Celebrate
                if (this.ringProgress.parentElement) {
                    this.ringProgress.parentElement.parentElement.style.animation = 'celebrate 0.5s ease';
                    setTimeout(() => { if(this.ringProgress.parentElement) this.ringProgress.parentElement.parentElement.style.animation = ''; }, 600);
                }
            } else if (pct >= 50) {
                this.ringStatSub.innerText = '¡Vas bien, seguí así! 💪';
            } else {
                this.ringStatSub.innerText = `Quedan ${total - completed} hábitos pendientes`;
            }
        }

        // Set ring color based on progress
        if (pct === 100) {
            this.ringProgress.style.stroke = '#22c55e';
        } else {
            this.ringProgress.style.stroke = 'url(#ringGradient)';
        }
    }

    async toggleDailyActivity(cellId) {
        const now = new Date();
        const year = now.getFullYear();
        const month = String(now.getMonth() + 1).padStart(2, '0');
        const day = String(now.getDate()).padStart(2, '0');
        const todayDateStr = `${year}-${month}-${day}`;
        const key = `${todayDateStr}_${cellId}`;
        const completed = !this.state.completion[key];
        
        if (completed) {
            this.state.completion[key] = true;
            const eventId = this.state.calendar[cellId]?.event_id;
            if (eventId) {
                await this.supabase.from('activity_logs').insert({
                    calendar_event_id: eventId,
                    notes: key,
                    progress_percentage: 100
                });
            }
        } else {
            delete this.state.completion[key];
            await this.supabase.from('activity_logs').delete().eq('notes', key);
        }
        
        this.saveState();
        this.renderAll();
    }

    // --- Reporte Mensual ---
    renderMonthlyReport() {
        if (!this.reportContainer) return;
        this.reportContainer.innerHTML = '';
        
        const now = new Date();
        const year = now.getFullYear();
        const month = String(now.getMonth() + 1).padStart(2, '0');
        const todayDate = now.getDate();
        const currentMonthPrefix = `${year}-${month}`; 
        
        let completedThisMonth = 0;
        Object.keys(this.state.completion).forEach(key => {
            if (key.startsWith(currentMonthPrefix)) {
                completedThisMonth++;
            }
        });

        this.monthlyTotalRatio.innerText = `${completedThisMonth}`;

        const daysIndex = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
        const hours = [6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 1, 2, 3, 4, 5];

        let htmlContent = '';
        
        for (let d = todayDate; d >= 1; d--) {
            const dayStr = String(d).padStart(2, '0');
            const dateStr = `${currentMonthPrefix}-${dayStr}`;
            
            const dateObj = new Date(year, now.getMonth(), d);
            const dayOfWeekName = daysIndex[dateObj.getDay()];
            
            const dayActivities = [];

            // 1. Actividades programadas actualmente para este día de la semana
            hours.forEach(hour => {
                const cellId = `${dayOfWeekName}_${hour}`;
                const activityObj = this.state.calendar[cellId];
                if (activityObj) {
                    const activityTitle = typeof activityObj === 'object' ? activityObj.title : activityObj;
                    const isCompleted = !!this.state.completion[`${dateStr}_${cellId}`];
                    dayActivities.push({
                        time: hour,
                        name: activityTitle,
                        completed: isCompleted
                    });
                }
            });

            // 2. Actividades históricas completadas que ya no están en el calendario
            Object.keys(this.state.completion).forEach(key => {
                if (key.startsWith(dateStr + '_')) {
                    const parts = key.split('_');
                    if (parts.length >= 3) {
                        const h = parseInt(parts[2], 10);
                        if (!dayActivities.find(a => a.time === h)) {
                            dayActivities.push({
                                time: h,
                                name: "Actividad Histórica",
                                completed: true
                            });
                        }
                    }
                }
            });

            if (dayActivities.length > 0) {
                // Ordenar por hora según la regla de hours
                dayActivities.sort((a, b) => hours.indexOf(a.time) - hours.indexOf(b.time));

                let completedDay = dayActivities.filter(a => a.completed).length;
                let dayPct = dayActivities.length > 0 ? Math.round((completedDay / dayActivities.length) * 100) : 0;
                let pctColor = dayPct === 100 ? 'var(--success-color)' : dayPct >= 50 ? 'var(--warning-color)' : 'var(--danger-color)';

                let dayHtml = `
                    <div class="day-report-group">
                        <div class="day-report-header">
                            <span>${dayOfWeekName.substring(0,3).toUpperCase()} ${dayStr}</span>
                            <span style="margin-left: auto; color: ${pctColor}; font-size: 0.65rem;">${dayPct}%</span>
                        </div>
                        <div class="day-report-body">
                `;
                dayActivities.forEach(act => {
                    const actColor = act.completed ? 'var(--success-color)' : 'var(--danger-color)';
                    const actIcon = act.completed ? 'check-circle' : 'x-circle';
                    
                    dayHtml += `
                        <div class="act-row">
                            <span class="act-name font-mono" style="color: ${actColor}; opacity: ${act.completed ? '1' : '0.65'}; text-decoration: ${act.completed ? 'none' : 'line-through'};">${act.name}</span>
                            <span class="act-time font-mono" style="color: ${actColor}; opacity: ${act.completed ? '1' : '0.65'}">
                                ${act.time}:00
                                <i data-lucide="${actIcon}" style="width:12px;height:12px;"></i>
                            </span>
                        </div>
                    `;
                });
                dayHtml += `</div></div>`;
                htmlContent += dayHtml;
            }
        }
        
        if (!htmlContent) {
            this.reportContainer.innerHTML = '<div class="log-entry system" style="text-align:center; padding: 2rem 0; opacity: 0.6;">Sin cumplimiento táctico en este ciclo.</div>';
        } else {
            this.reportContainer.innerHTML = htmlContent;
        }
    }

    // --- Metas y Proyectos ---
    renderGoals() {
        if(!this.goalsContainer) return;
        this.goalsContainer.innerHTML = '';

        if (this.state.goals.length === 0) {
            this.goalsContainer.innerHTML = '<div class="log-entry system">No hay proyectos registrados. ¡Creá tu primera meta! 🚀</div>';
        }

        this.state.goals.forEach((goal, i) => {
            if(!goal.milestones) goal.milestones = [];
            const total = goal.milestones.length;
            const completed = goal.milestones.filter(m => m.completed).length;
            const pct = total === 0 ? 0 : Math.round((completed / total) * 100);
            
            const card = document.createElement('div');
            card.className = 'goal-card animate-in';
            card.style.animationDelay = `${i * 50}ms`;
            card.title = 'Ver hitos del proyecto';
            
            card.onclick = (e) => {
                if(e.target.closest('.action-icon')) {
                    this.deleteGoal(goal.id);
                } else {
                    this.showGoalDetailsModal(goal.id);
                }
            };
            
            card.innerHTML = `
                <div class="goal-header">
                    <span class="goal-name">${goal.title || goal.name}</span>
                    <span class="goal-pct">${pct}%</span>
                </div>
                <div class="progress-bar-container" style="height: 5px; margin-bottom: 0.6rem;">
                    <div class="progress-bar-fill" style="width: ${pct}%; background: linear-gradient(90deg, #3b82f6, #06b6d4);"></div>
                </div>
                <div class="goal-milestone-count">
                    <span>${completed} / ${total} hitos</span>
                    <i data-lucide="trash-2" class="action-icon" style="color:var(--danger-color);" title="Eliminar"></i>
                </div>
            `;
            this.goalsContainer.appendChild(card);
        });
    }

    async deleteGoal(id) {
        if(confirm('¿Eliminar permanente la directriz principal?')) {
            await this.supabase.from('goals').delete().eq('id', id);
            this.state.goals = this.state.goals.filter(g => g.id !== id);
            this.saveState();
            this.renderAll();
        }
    }

    // Modal de Detalles de la Meta (Hitos)
    showGoalDetailsModal(goalId) {
        this.selectedGoalId = goalId;
        const goal = this.state.goals.find(g => g.id === goalId);
        if (!goal) return;
        const goalTitle = goal.title || goal.name || '';

        document.getElementById('goalDetailsTitle').innerText = `< ${goalTitle.toUpperCase()} />`;
        this.renderMilestones();
        document.getElementById('goalDetailsModalOverlay').classList.remove('hidden');
        setTimeout(() => document.getElementById('newMilestoneInput').focus(), 100);
    }

    closeGoalDetailsModal() {
        document.getElementById('goalDetailsModalOverlay').classList.add('hidden');
        this.selectedGoalId = null;
    }

    showMorningTextModal(e) {
        if(e) e.stopPropagation();
        document.getElementById('morningTextModalOverlay').classList.remove('hidden');
    }

    closeMorningTextModal() {
        document.getElementById('morningTextModalOverlay').classList.add('hidden');
    }

    async addMilestone() {
        const input = document.getElementById('newMilestoneInput');
        if(!input) return;
        const name = input.value.trim();
        if (!name) return;

        const goal = this.state.goals.find(g => g.id === this.selectedGoalId);
        if (!goal) return;

        if (!goal.milestones) goal.milestones = [];
        
        const { data } = await this.supabase.from('milestones').insert({
            goal_id: this.selectedGoalId,
            name: name,
            completed: false
        }).select().single();

        if (data) {
            goal.milestones.push(data);
        }

        input.value = '';
        await this.updateGoalProgress(goal);
    }

    async toggleMilestone(mId) {
        const goal = this.state.goals.find(g => g.id === this.selectedGoalId);
        if (!goal) return;
        const ms = goal.milestones.find(m => m.id === mId);
        if (!ms) return;

        ms.completed = !ms.completed;
        await this.supabase.from('milestones').update({ completed: ms.completed }).eq('id', mId);
        await this.updateGoalProgress(goal);
    }

    async deleteMilestone(mId) {
        const goal = this.state.goals.find(g => g.id === this.selectedGoalId);
        if (!goal) return;
        
        await this.supabase.from('milestones').delete().eq('id', mId);
        goal.milestones = goal.milestones.filter(m => m.id !== mId);
        await this.updateGoalProgress(goal);
    }

    async updateMilestoneComment(mId, commentText) {
        const goal = this.state.goals.find(g => g.id === this.selectedGoalId);
        if (!goal) return;
        const ms = goal.milestones.find(m => m.id === mId);
        if (!ms) return;

        ms.comment = commentText;
        await this.supabase.from('milestones').update({ comment: commentText }).eq('id', mId);
    }

    async updateGoalProgress(goal) {
        const total = goal.milestones.length;
        const completed = goal.milestones.filter(m => m.completed).length;
        goal.progress_percentage = total === 0 ? 0 : Math.round((completed / total) * 100);
        await this.supabase.from('goals').update({ progress_percentage: goal.progress_percentage }).eq('id', goal.id);
        
        this.renderMilestones();
        this.renderAll();
    }

    renderMilestones() {
        const container = document.getElementById('milestonesContainer');
        const pbFill = document.getElementById('goalDetailsProgressBar');
        const pbText = document.getElementById('goalDetailsProgressText');

        const goal = this.state.goals.find(g => g.id === this.selectedGoalId);
        if (!goal) return;

        container.innerHTML = '';
        if (!goal.milestones) goal.milestones = [];

        const total = goal.milestones.length;
        const completed = goal.milestones.filter(m => m.completed).length;
        const pct = total === 0 ? 0 : Math.round((completed / total) * 100);

        pbFill.style.width = `${pct}%`;
        pbText.innerText = `${pct}%`;

        if (goal.milestones.length === 0) {
            container.innerHTML = '<div class="log-entry system text-center" style="font-size:0.9rem; opacity: 0.5;">No hay etapas registradas. Inyecte datos.</div>';
        }

        goal.milestones.forEach(ms => {
            const card = document.createElement('div');
            card.className = 'item-card';
            card.style.borderLeft = ms.completed ? '3px solid var(--success-color)' : '3px solid var(--accent-primary)';
            
            card.innerHTML = `
                <div style="display:flex; align-items:flex-start; gap:0.875rem;">
                    <div class="habit-check ${ms.completed ? 'done' : ''}" style="margin-top: 2px; flex-shrink: 0;" onclick="app.toggleMilestone('${ms.id}')">
                        <i data-lucide="check" class="check-icon" style="opacity: ${ms.completed ? 1 : 0}"></i>
                    </div>
                    <div style="flex:1; min-width:0;">
                        <span style="display:block; font-size: 0.85rem; font-weight: 600; color: ${ms.completed ? 'var(--success-color)' : 'var(--text-primary)'}; text-decoration: ${ms.completed ? 'line-through' : 'none'}; letter-spacing:0.3px;">${ms.name}</span>
                        <input type="text" class="jarvis-input" style="margin-top: 0.4rem; padding: 0.35rem 0.6rem; font-size: 0.8rem; border-radius: 6px; width: 100%;" value="${ms.comment || ''}" onchange="app.updateMilestoneComment('${ms.id}', this.value)" placeholder="Agregar comentario o feedback...">
                    </div>
                    <i data-lucide="trash-2" class="action-icon" style="margin-top: 4px; color: var(--danger-color); flex-shrink:0;" onclick="app.deleteMilestone('${ms.id}')"></i>
                </div>
            `;
            container.appendChild(card);
        });

        if (window.lucide) {
            window.lucide.createIcons();
        }
    }

    // --- Calendar ---
    renderCalendar() {
        if (!this.calendarContainer) return;
        this.calendarContainer.innerHTML = '';
        
        const days = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];
        const hours = [6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 1, 2, 3, 4, 5];

        const corner = document.createElement('div');
        corner.className = 'cal-header';
        this.calendarContainer.appendChild(corner);
        
        days.forEach(day => {
            const el = document.createElement('div');
            el.className = 'cal-header font-mono';
            el.innerText = day.substring(0, 3).toUpperCase();
            this.calendarContainer.appendChild(el);
        });

        hours.forEach(hour => {
            const timeEl = document.createElement('div');
            timeEl.className = 'cal-time font-mono';
            timeEl.innerText = `${hour}:00`;
            this.calendarContainer.appendChild(timeEl);

            days.forEach(day => {
                const cellId = `${day}_${hour}`;
                const activityObj = this.state.calendar[cellId];
                const activityTitle = activityObj ? (activityObj.title || activityObj) : '';
                
                const cell = document.createElement('div');
                cell.className = `cal-cell ${activityTitle ? 'has-event' : ''}`;
                cell.onclick = () => this.showCalendarModal(day, hour, activityTitle);
                
                if (activityTitle) {
                    cell.innerHTML = `<span class="event-text" title="${activityTitle}">${activityTitle}</span>`;
                }
                
                this.calendarContainer.appendChild(cell);
            });
        });

        // Add the time indicator line
        const indicator = document.createElement('div');
        indicator.id = 'calendarTimeIndicator';
        indicator.className = 'calendar-time-indicator';
        this.calendarContainer.appendChild(indicator);
        
        this.updateTimeIndicator();
        
        // Auto-scroll al indicador la primera vez que se carga
        if (!this.scrolledToTime) {
            this.scrolledToTime = true;
            setTimeout(() => {
                const scrollPos = parseInt(indicator.style.top) - (this.calendarContainer.clientHeight / 2);
                if (scrollPos > 0) {
                    this.calendarContainer.scrollTo({ top: scrollPos, behavior: 'smooth' });
                }
            }, 500);
        }
    }

    updateTimeIndicator() {
        const indicator = document.getElementById('calendarTimeIndicator');
        if (!indicator) return;

        const now = new Date();
        
        // Asignar a la columna del día actual
        const day = now.getDay(); // 0(Dom) a 6(Sab)
        const colIndex = (day === 0) ? 8 : day + 1; 
        indicator.style.gridColumn = `${colIndex} / span 1`;
        indicator.style.gridRow = '1 / -1';

        let currH = now.getHours();
        if (currH === 0) currH = 24;
        
        const hoursArr = [6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 1, 2, 3, 4, 5];
        const index = hoursArr.indexOf(currH);
        
        if (index === -1) {
            indicator.style.display = 'none';
            return;
        }

        indicator.style.display = 'block';
        const currM = now.getMinutes();
        const baseTop = 28;
        const rowHeight = 39;
        const topPx = baseTop + (index * rowHeight) + ((currM / 60) * rowHeight);
        
        indicator.style.top = `${topPx}px`;
    }

    // --- Modals (General) ---
    showAddGoalModal() {
        this.currentModalMode = 'goal';
        this.modalTitle.innerText = "NUEVO_PROYECTO.meta";
        this.modalDeleteBtn.style.display = 'none';
        this.modalInputName.value = '';
        this.modalOverlay.classList.remove('hidden');
        setTimeout(() => this.modalInputName.focus(), 100);
    }

    showCalendarModal(day, hour, currentActivity) {
        this.currentModalMode = 'calendar';
        this.selectedCalCell = `${day}_${hour}`;
        this.modalTitle.innerText = `ACTIVIDAD::${day.toUpperCase()}[${hour}:00]`;
        this.modalInputName.value = currentActivity || '';
        
        if (currentActivity) {
            this.modalDeleteBtn.style.display = 'flex';
        } else {
            this.modalDeleteBtn.style.display = 'none';
        }
        
        this.modalOverlay.classList.remove('hidden');
        setTimeout(() => this.modalInputName.focus(), 100);
    }

    closeModal() {
        this.modalOverlay.classList.add('hidden');
        this.currentModalMode = null;
    }

    async handleModalSubmit() {
        const name = this.modalInputName.value.trim();
        if(!name && this.currentModalMode !== 'calendar') {
            this.closeModal();
            return;
        }

        if (this.currentModalMode === 'goal') {
            const { data } = await this.supabase.from('goals').insert({
                title: name,
                progress_percentage: 0
            }).select().single();
            
            if (data) {
                data.milestones = [];
                this.state.goals.push(data);
            }
        } else if (this.currentModalMode === 'calendar') {
            const cellId = this.selectedCalCell;
            
            if (name) {
                const existingId = this.state.calendar[cellId]?.event_id;
                if (existingId) {
                    await this.supabase.from('calendar_events').update({ title: name }).eq('id', existingId);
                    this.state.calendar[cellId].title = name;
                } else {
                    const { data } = await this.supabase.from('calendar_events').insert({
                        title: name,
                        category: cellId,
                        start_datetime: new Date().toISOString()
                    }).select().single();
                    if (data) {
                        this.state.calendar[cellId] = { title: data.title, event_id: data.id };
                    }
                }
            } else {
                const existingId = this.state.calendar[cellId]?.event_id;
                if (existingId) {
                    await this.supabase.from('calendar_events').delete().eq('id', existingId);
                }
                delete this.state.calendar[cellId];
            }
        }

        this.renderAll();
        this.closeModal();
    }
}

window.onload = () => {
    window.app = new JarvisSystem();
};
